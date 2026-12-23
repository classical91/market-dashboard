require("dotenv").config();

const { createApp } = require("./src/app");
const { config } = require("./src/config/env");
const { resolveDataDir } = require("./src/utils/data-dir");

const app = createApp();

const server = app.listen(config.port, () => {
  console.log(`Market Intel running on port ${config.port}`);
  console.log(`Persistent data directory: ${resolveDataDir()}`);
  app.locals.newsBatchRequests.start();
  if (config.signalBot.enabled) {
    app.locals.signalBot.start();
  } else {
    console.log("[SignalBot] Disabled via SIGNAL_BOT_ENABLED=false");
  }
  // Same contract as the signal bot: timers are started here, never in
  // createApp(), so tests and the build check don't leave a loop running.
  // start() is a no-op that logs when ENABLE_LIVE_SCANNER is not "true"; a
  // null service means the config itself failed to load.
  if (app.locals.liveScanner) {
    app.locals.liveScanner.start();
  } else {
    console.log("[LiveScanner] Not configured — check LIVE_SCANNER_* settings");
  }
  if (app.locals.liveResearch) app.locals.liveResearch.start();
  app.locals.solanaObserver.start();
  // Same contract again: the broadcast channel watch is a timer, so it starts
  // here rather than in createApp(). start() logs and returns when the watch
  // is disabled or Telegram is unconfigured.
  if (app.locals.broadcastIngest) app.locals.broadcastIngest.start();
  // The RSI Matrix samples CoinGecko /global to build the dominance and TOTAL
  // history no free API serves. A timer, so it starts here too.
  if (app.locals.rsiMatrix) app.locals.rsiMatrix.startSampler();
  // Background summaries for the public YouTube feeds (Archaeo). Logs and
  // returns when GEMINI_API_KEY is unset or PUBLIC_FEED_AUTO_SUMMARIES=0.
  if (app.locals.publicFeedSummarizer) app.locals.publicFeedSummarizer.start();
  // The FarmClaw push sweep (handoffs queued before the hook was set, or
  // left mid-push by a restart) is a timer as well.
  if (app.locals.farmclawPusher?.enabled) {
    app.locals.farmclawPusher.start();
    console.log(`[FarmclawPusher] Sending FarmClaw taps to OpenClaw agent "${config.farmclawOpenclaw.agentId}"`);
  } else {
    console.log("[FarmclawPusher] Off: FarmClaw taps only queue (set FARMCLAW_OPENCLAW_HOOKS_URL and FARMCLAW_OPENCLAW_HOOK_TOKEN)");
  }
  // KuCoin Live Trades: the shared upstream sockets and the SSE batching /
  // watchdog timers start here, never in createApp().
  if (app.locals.kucoinLiveTrades) app.locals.kucoinLiveTrades.start();
});

// Close the KuCoin sockets and end open SSE streams on shutdown, so a
// redeploy does not leave half-open upstream connections behind.
let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[Server] ${signal} received, shutting down`);
  try { if (app.locals.kucoinLiveTrades) app.locals.kucoinLiveTrades.stop(); } catch (err) { console.error(err); }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
}
process.once("SIGTERM", () => shutdown("SIGTERM"));
process.once("SIGINT", () => shutdown("SIGINT"));
