import { readFileSync } from "node:fs";
import { createLiveData } from "../../src/livedata.js";
// Offline dialogue harness (docs/explanation/conversation-design.md FIX-01). Hard rules from §7:
// - no network: globalThis.fetch throws on ANY host, so a missed stub fails loudly;
// - fake credentials only, so aisearch.js never reaches the login Keychain and llm.js
//   never needs a real key (the env var is checked before the Keychain);
// - retrieval, web fallback, persistence and the LLM are injected stubs (buildGraph(deps)),
//   so nothing is written to the shared AI Search instance;
// - checkpoints live in MemorySaver; Postgres only via scratchPgUri() (layer L4).
process.env.OPENAI_API_KEY = "test-not-a-key";
process.env.CLOUDFLARE_AI_SEARCH_TOKEN = "test-not-a-token";
process.env.CF_ACCOUNT_ID = "test-account";
process.env.SERPER_API_KEY = "test-not-a-key";
globalThis.fetch = async (url) => {
  throw new Error(`network is forbidden in the dialogue harness (tried ${url})`);
};

const { MemorySaver } = await import("@langchain/langgraph");
const { buildGraph, RAG_RETRY } = await import("../../src/graph.js");
const { handleTurn } = await import("../../src/turn.js");

export const LIVE_DB_DEFAULT = "postgresql://mcp@127.0.0.1:5433/ragdb";

/** Stub dependencies that record every call. `answer` decides the LLM text. */
export function makeDeps({ answer = (q) => `Answer to: ${q}`, similarity = 0.9, chunks, web = [], rewrite = null, liveFetch = null } = {}) {
  const calls = { retrieve: [], synthesize: [], webFallback: [], persist: [], rewrite: [], live: [] };
  const deps = {
    retrieve: async (question, opts) => {
      calls.retrieve.push({ question, opts });
      return (
        chunks ?? [{ content: "stub chunk", similarity, metadata: { url: "https://www.canada.ca/en/immigration-refugees-citizenship/services/stub.html", title: "Stub" } }]
      );
    },
    topSimilarity: (cs) => (cs.length ? Math.max(...cs.map((c) => c.similarity ?? 0)) : 0),
    synthesize: async (question, cs) => {
      calls.synthesize.push({ question, chunks: cs });
      return answer(question, cs);
    },
    webFallback: async (question) => {
      calls.webFallback.push(question);
      return web;
    },
    persistWebFallback: async (cs) => {
      calls.persist.push(cs);
    },
    // FIX-20: live IRCC feeds, served from fixtures in the feeds' measured shape (never the network).
    live: createLiveData({
      logger: { error: () => {} },
      fetch:
        liveFetch ??
        (async (url) => {
          calls.live.push(url);
          const f = /ptime/.test(url) ? "data-ptime-en.json" : /country/.test(url) ? "data-country-name-en.json" : "ee_rounds_123_en.json";
          return { ok: true, status: 200, text: async () => readFileSync(new URL(`../fixtures/ircc-json/${f}`, import.meta.url), "utf8") };
        }),
    }),
    // FIX-16: the question-in-context rewrite (an LLM call in production).
    rewrite: async (question, previous) => {
      calls.rewrite.push({ question, previous });
      return rewrite ? rewrite(question, previous) : `${question} (about: ${previous.at(-1)})`;
    },
  };
  return { deps, calls };
}

/**
 * A harness around one chat: a real compiled graph (MemorySaver) + handleTurn with
 * recording send/presence. `turn(text)` runs one inbound message and returns the
 * outbound events it produced (the per-message outbound budget, §4).
 */
export function makeHarness(depOpts = {}, { jid = "15550000001@s.whatsapp.net", now } = {}) {
  const { deps, calls } = makeDeps(depOpts);
  // Same retry semantics as production, minus the 500 ms wait.
  const graph = buildGraph({ ...deps, retryPolicy: { ...RAG_RETRY, initialInterval: 1 } }).compile({ checkpointer: new MemorySaver() });
  const failures = new Map(); // per-harness, so tests never share a saved failed question
  const outbox = [];
  const quiet = { log: () => {}, error: () => {} };
  let sentSeq = 0;
  const send = async (to, content, options) => {
    outbox.push({ kind: "send", to, text: content.text, options });
    return { key: { id: `BOT${++sentSeq}` } }; // like Baileys: the sent WAMessage
  };
  const presence = async (state, to) => {
    outbox.push({ kind: "presence", to, state });
  };
  async function turn(text, extra = {}) {
    const before = outbox.length;
    const result = await handleTurn({ jid, text, graph, send, presence, logger: quiet, failures, ...(now ? { now } : {}), ...extra });
    const events = outbox.slice(before);
    return { ...result, events, sends: events.filter((e) => e.kind === "send").map((e) => e.text) };
  }
  return { graph, calls, outbox, turn, jid, failures };
}

/** Layer L4: the ONLY way a test may reach Postgres. Refuses the live checkpoint DB. */
export function scratchPgUri(env = process.env) {
  const uri = env.IRCC_TEST_PG_URI;
  if (!uri) throw new Error("IRCC_TEST_PG_URI is not set: L4 persistence tests need a scratch Postgres");
  if (uri === env.RAGDB_URI || uri === LIVE_DB_DEFAULT) {
    throw new Error("IRCC_TEST_PG_URI points at the live checkpoint database (RAGDB_URI or its default): refusing");
  }
  return uri;
}
