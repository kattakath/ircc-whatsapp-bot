// Which WhatsApp Web version the socket advertises. WhatsApp closes a login from a
// version it has retired with "Connection Failure" 405 (client_too_old), and the bot
// then exits after MAX_RECONNECT_ATTEMPTS for launchd/systemd to restart it, so a
// stale version loops for as long as it stays stale.
//
// Baileys' fetchLatestBaileysVersion() does not ask WhatsApp: it parses the constant
// on the Baileys repo's master and reports isLatest: true. When WhatsApp retired
// 2.3000.1043857760 (about Nov 30 to Dec 1, 2026), that constant kept serving the
// rejected number until master was bumped (WhiskeySockets/Baileys#2943), and this bot
// restarted 1,033 times on 405. fetchLatestWaWebVersion() reads client_revision from
// web.whatsapp.com/sw.js, the live value, so it goes first; the repo constant is
// the fallback, then Baileys' bundled default.
//
// Both helpers swallow their own failures and return the bundled constant with
// isLatest: false, so the chain branches on isLatest, not on a thrown error.
export async function resolveWaVersion({ fetchers, log = console }) {
  const failures = [];
  for (const [source, fetchVersion] of fetchers) {
    let result;
    try {
      result = await fetchVersion();
    } catch (error) {
      result = { isLatest: false, error };
    }
    if (result?.isLatest && Array.isArray(result.version)) {
      log.log(`WhatsApp Web version ${result.version.join(".")} (from ${source}).`);
      return { version: result.version, source };
    }
    failures.push(`${source}: ${result?.error?.message ?? "not latest"}`);
  }
  // undefined lets makeWASocket use its own bundled default.
  log.warn(`No live WhatsApp Web version (${failures.join("; ")}). Using Baileys' bundled default.`);
  return { version: undefined, source: "bundled" };
}
