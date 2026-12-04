// The advertised WhatsApp Web version: live sw.js first, then the Baileys repo constant.
import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveWaVersion } from "../src/waversion.js";

const quiet = { log() {}, warn() {} };
const BUNDLED = [2, 3000, 1];

test("the live WhatsApp Web version wins when it is available", async () => {
  const r = await resolveWaVersion({
    log: quiet,
    fetchers: [
      ["web.whatsapp.com", async () => ({ version: [2, 3000, 3], isLatest: true })],
      ["baileys-repo", async () => ({ version: [2, 3000, 2], isLatest: true })],
    ],
  });
  assert.deepEqual(r, { version: [2, 3000, 3], source: "web.whatsapp.com" });
});

test("a swallowed failure (isLatest: false, bundled constant) falls through to the next source", async () => {
  const r = await resolveWaVersion({
    log: quiet,
    fetchers: [
      ["web.whatsapp.com", async () => ({ version: BUNDLED, isLatest: false, error: { message: "403" } })],
      ["baileys-repo", async () => ({ version: [2, 3000, 2], isLatest: true })],
    ],
  });
  assert.deepEqual(r, { version: [2, 3000, 2], source: "baileys-repo" });
});

test("a throw is a failure too; when every source fails the socket keeps Baileys' default", async () => {
  const warnings = [];
  const r = await resolveWaVersion({
    log: { log() {}, warn: (m) => warnings.push(m) },
    fetchers: [
      ["web.whatsapp.com", async () => { throw new Error("offline"); }],
      ["baileys-repo", async () => ({ version: BUNDLED, isLatest: false })],
    ],
  });
  assert.deepEqual(r, { version: undefined, source: "bundled" });
  assert.match(warnings[0], /web\.whatsapp\.com: offline; baileys-repo: not latest/);
});
