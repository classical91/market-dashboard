"use strict";

const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { SignalBotService } = require("../src/services/signal-bot");
const { MemoryCache } = require("../src/services/cache");
const { PersistentReporterCache } = require("../src/services/persistent-cache");
const { TelegramService } = require("../src/services/telegram");

function recordingTelegram(onSend = () => {}) {
  return {
    configured: true,
    alertDeliveries: (messages) => messages,
    signalAlertMessages: (events) => [{ kind: "signal", events }],
    patternAlertMessages: (events) => [{ kind: "pattern", events }],
    async sendAlertDelivery({ kind, events }) {
      onSend(kind, events);
      return true;
    },
  };
}

function makeBot({ signalsByCycle }) {
  let cycle = -1;
  const sent = [];
  const screener = {
    // scanAll is called once per timeframe per cycle; advance the cycle only
    // on the first timeframe so both timeframes see the same cycle's data.
    _calls: 0,
    async scanAll(interval) {
      if (this._calls % 2 === 0) cycle += 1;
      this._calls += 1;
      return signalsByCycle[Math.min(cycle, signalsByCycle.length - 1)].map((entry) => ({
        ...entry,
        interval,
      }));
    },
  };
  const telegram = recordingTelegram((kind, events) => {
    if (kind === "signal") sent.push(events);
  });
  const bot = new SignalBotService({
    signalScreenerService: screener,
    telegramService: telegram,
    stateCache: new MemoryCache(),
    timeframes: ["4h", "1D"],
  });
  return { bot, sent };
}

test("first scan baselines silently, a flip alerts once, and holding state stays quiet", async () => {
  const { bot, sent } = makeBot({
    signalsByCycle: [
      [{ symbol: "BTCUSDT", signal: "FLAT", score: 50 }],
      [{
        symbol: "BTCUSDT",
        signal: "LONG",
        score: 83,
        trendRegime: "TREND_UP",
        indicators: { rsi: 56.2, macdBullish: true, aboveVwap: true, bullishChecks: 5 },
      }],
      [{ symbol: "BTCUSDT", signal: "LONG", score: 83 }],
    ],
  });

  const first = await bot.runOnce();
  assert.equal(first.screenerTransitions.length, 0, "baseline scan must not alert");
  assert.equal(sent.length, 0);

  const second = await bot.runOnce();
  assert.equal(second.screenerTransitions.length, 2, "FLAT->LONG should alert on both timeframes");
  assert.equal(second.screenerTransitions[0].from, "FLAT");
  assert.equal(second.screenerTransitions[0].to, "LONG");
  assert.equal(second.screenerTransitions[0].score, 83);
  assert.equal(second.screenerTransitions[0].trendRegime, "TREND_UP");
  assert.equal(second.screenerTransitions[0].indicators.rsi, 56.2);
  assert.equal(sent.length, 1, "transitions are batched into one send");

  const third = await bot.runOnce();
  assert.equal(third.screenerTransitions.length, 0, "unchanged signal must not re-alert");
  assert.equal(sent.length, 1);
});

test("errored scan rows neither alert nor clobber the stored state", async () => {
  const { bot, sent } = makeBot({
    signalsByCycle: [
      [{ symbol: "ETHUSDT", signal: "SHORT", score: 67 }],
      [{ symbol: "ETHUSDT", error: "Binance klines HTTP 500" }],
      [{ symbol: "ETHUSDT", signal: "SHORT", score: 67 }],
    ],
  });

  await bot.runOnce(); // baseline SHORT
  await bot.runOnce(); // errored cycle — no data, no state change
  const third = await bot.runOnce(); // back to SHORT: same as stored state
  assert.equal(third.screenerTransitions.length, 0, "recovering with the same signal must not alert");
  assert.equal(sent.length, 0);
});

function makeChart(close) {
  return { candles: [[0, close, close + 1, close - 1, close]] };
}

function makePatternBot({ patternsByCycle }) {
  let cycle = -1;
  const patternSent = [];
  const logged = [];
  const patternScanner = {
    _calls: 0,
    async scanAll() {
      cycle += 1;
      return patternsByCycle[Math.min(cycle, patternsByCycle.length - 1)].map((row) => ({
        candleCloseTime: Date.now() - 60_000 + cycle * 1000,
        ...row,
      }));
    },
  };
  const telegram = recordingTelegram((kind, events) => {
    if (kind === "pattern") patternSent.push(events);
  });
  const tracker = {
    async resolveDue() { return []; },
    log(entry) { logged.push(entry); },
  };
  const bot = new SignalBotService({
    signalScreenerService: { async scanAll() { return []; } },
    patternScannerService: patternScanner,
    patternTrackerService: tracker,
    telegramService: telegram,
    stateCache: new MemoryCache(),
    timeframes: ["4h"],
  });
  return { bot, patternSent, logged };
}

test("a pattern reaching breakout alerts and is not re-alerted while it stays breakout", async () => {
  const { bot, patternSent, logged } = makePatternBot({
    patternsByCycle: [
      [{ symbol: "BTCUSDT", interval: "4h", pattern: { pattern: "Falling Wedge", bias: "bullish", status: "forming", score: 40 }, divergence: null, chart: makeChart(100) }],
      [{ symbol: "BTCUSDT", interval: "4h", pattern: { pattern: "Falling Wedge", bias: "bullish", status: "breakout", breakoutCrossed: true, score: 62 }, divergence: null, chart: makeChart(105) }],
      [{ symbol: "BTCUSDT", interval: "4h", pattern: { pattern: "Falling Wedge", bias: "bullish", status: "breakout", score: 62 }, divergence: null, chart: makeChart(106) }],
    ],
  });

  await bot.runOnce(); // baseline: forming, recorded silently
  assert.equal(patternSent.length, 0);
  assert.equal(logged.length, 0, "baseline must not log a tracker entry either");

  const second = await bot.runOnce(); // forming -> breakout
  assert.equal(second.patternEvents.length, 1);
  assert.equal(second.patternEvents[0].kind, "breakout");
  assert.equal(second.patternEvents[0].name, "Falling Wedge");
  assert.equal(patternSent.length, 1);
  assert.equal(logged.length, 1, "the breakout transition should be tracker-logged");
  assert.equal(logged[0].entryPrice, 105, "logged at the breakout cycle's price, not the earlier forming price");

  await bot.runOnce(); // still breakout, same pattern — no re-alert
  assert.equal(patternSent.length, 1);
});

test("a fresh divergence alerts and is tracker-logged, but does not re-alert while unchanged", async () => {
  const { bot, patternSent, logged } = makePatternBot({
    patternsByCycle: [
      [{ symbol: "ETHUSDT", interval: "4h", pattern: null, divergence: null, chart: null }],
      [{ symbol: "ETHUSDT", interval: "4h", pattern: null, divergence: { type: "Regular Bullish", bias: "bullish", pivotTimes: [1, 2] }, chart: makeChart(50) }],
      [{ symbol: "ETHUSDT", interval: "4h", pattern: null, divergence: { type: "Regular Bullish", bias: "bullish", pivotTimes: [1, 2] }, chart: makeChart(51) }],
      [{ symbol: "ETHUSDT", interval: "4h", pattern: null, divergence: { type: "Regular Bullish", bias: "bullish", pivotTimes: [2, 3] }, chart: makeChart(52) }],
      [{ symbol: "ETHUSDT", interval: "4h", pattern: null, divergence: null, chart: null }],
      [{ symbol: "ETHUSDT", interval: "4h", pattern: null, divergence: { type: "Regular Bullish", bias: "bullish", pivotTimes: [2, 3] }, chart: makeChart(52) }],
    ],
  });

  await bot.runOnce(); // baseline: no divergence
  const second = await bot.runOnce(); // null -> Regular Bullish
  assert.equal(second.patternEvents.length, 1);
  assert.equal(second.patternEvents[0].kind, "divergence");
  assert.equal(logged.length, 1);
  assert.equal(logged[0].kind, "divergence");
  assert.equal(logged[0].entryPrice, 50);

  await bot.runOnce(); // same divergence persists — no re-alert, no re-log
  assert.equal(patternSent.length, 1);
  assert.equal(logged.length, 1);
  await bot.runOnce();
  assert.equal(patternSent.length, 2, "same divergence label with a new pivot must alert");
  assert.equal(logged.length, 2);
  await bot.runOnce();
  await bot.runOnce();
  assert.equal(patternSent.length, 2, "rediscovering the same pivots must stay quiet");
});

test("queued alerts resume after a restart and retry only the destination that failed", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "signal-bot-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "signal-bot-state.json");
  const telegram = new TelegramService({ botToken: "test-token", chatIds: ["-1001:4", "-1002"] });
  const fetchOrig = global.fetch;
  t.after(() => { global.fetch = fetchOrig; });
  let rateLimited = true;
  const attempts = [];
  global.fetch = async (_url, options) => {
    const { chat_id: chatId, message_thread_id: threadId, text } = JSON.parse(options.body);
    const pattern = text.includes("PATTERN SCANNER");
    attempts.push({ chatId, threadId, pattern });
    if (chatId === "-1002" && rateLimited) {
      return { ok: false, status: 429, text: async () => '{"ok":false,"parameters":{"retry_after":60}}' };
    }
    return { ok: true, json: async () => ({ ok: true }) };
  };

  const initialTime = Date.now();
  t.mock.method(Date, "now", () => initialTime + clockAdvance);
  let clockAdvance = 0;
  let breakout = false;
  const makeService = () => new SignalBotService({
    signalScreenerService: { async scanAll() {
      return [{ symbol: "BTCUSDT", signal: breakout ? "LONG" : "FLAT" }];
    } },
    patternScannerService: { async scanAll() {
      return [{
        symbol: "BTCUSDT", interval: "4h", candleCloseTime: initialTime - (breakout ? 1000 : 2000),
        pattern: breakout ? { pattern: "Rising Wedge", bias: "bullish", breakoutCrossed: true } : null,
        chart: makeChart(100),
      }];
    } },
    stateCache: new PersistentReporterCache(file, { strictWrites: true }),
    telegramService: telegram,
    timeframes: ["4h"],
  });

  const bot = makeService();
  await bot.runOnce();
  breakout = true;
  await bot.runOnce();
  assert.deepEqual(attempts, [
    { chatId: "-1001", threadId: 4, pattern: true },
    { chatId: "-1002", threadId: undefined, pattern: true },
    { chatId: "-1001", threadId: 4, pattern: false },
  ]);

  const restarted = makeService();
  rateLimited = false;
  await restarted.runOnce();
  assert.equal(attempts.length, 3, "Telegram retry_after must survive the restart");
  clockAdvance = 60_000;
  await restarted.runOnce();
  await restarted.runOnce();
  assert.deepEqual(attempts.slice(3), [
    { chatId: "-1002", threadId: undefined, pattern: true },
    { chatId: "-1002", threadId: undefined, pattern: false },
  ]);
});

test("stale and repeated pattern candles cannot create a fresh alert", async () => {
  const now = Date.now();
  const base = { symbol: "BTCUSDT", interval: "1h", chart: makeChart(100) };
  const breakout = { pattern: "Rising Wedge", bias: "bullish", breakoutCrossed: true };
  const { bot, patternSent, logged } = makePatternBot({ patternsByCycle: [
    [{ ...base, candleCloseTime: now - 120_000 }],
    [{ ...base, candleCloseTime: now - 3_600_000 * 3, pattern: breakout }],
    [{ ...base, candleCloseTime: now - 120_000, pattern: breakout }],
    [{ ...base, candleCloseTime: now - 60_000, pattern: breakout }],
  ] });
  await bot.runOnce();
  await bot.runOnce();
  await bot.runOnce();
  assert.equal(patternSent.length, 0);
  await bot.runOnce();
  assert.equal(patternSent.length, 1);
  assert.equal(logged[0].bias, "bullish");
});

test("bot without configured telegram or an active bridge reports itself disabled", () => {
  const bot = new SignalBotService({
    signalScreenerService: {},
    telegramService: { configured: false },
    stateCache: new MemoryCache(),
  });
  assert.equal(bot.enabled, false);
});

test("paper trading keeps the loop alive even with telegram switched off", () => {
  const bot = new SignalBotService({
    signalScreenerService: {},
    telegramService: { configured: false },
    tradeBridge: { active: true, requiresSchedule: true, async markOpenPositions() {}, async handleTransitions() { return []; } },
    stateCache: new MemoryCache(),
  });
  assert.equal(bot.enabled, true);
});

// ── Trading Lab bridge ──────────────────────────────────────────────────────

// One timeframe, one scanAll call per cycle — simpler than makeBot's
// two-timeframe bookkeeping, which the bridge does not need.
function makeBridgeBot({ bridge, signalsByCycle }) {
  let cycle = -1;
  return new SignalBotService({
    signalScreenerService: {
      async scanAll(interval) {
        cycle += 1;
        return signalsByCycle[Math.min(cycle, signalsByCycle.length - 1)].map((entry) => ({ ...entry, interval }));
      },
    },
    telegramService: recordingTelegram(),
    tradeBridge: bridge,
    stateCache: new MemoryCache(),
    timeframes: ["4h"],
  });
}

function recordingBridge(overrides = {}) {
  const calls = [];
  return {
    calls,
    active: true,
    requiresSchedule: true,
    async markOpenPositions() { calls.push(["mark"]); return []; },
    async handleTransitions(transitions) {
      calls.push(["handle", transitions]);
      return transitions.map((t) => ({ symbol: t.symbol, status: "dry-run" }));
    },
    ...overrides,
  };
}

test("transitions reach the bridge with their price, after open positions are marked", async () => {
  const bridge = recordingBridge();
  const bot = makeBridgeBot({
    bridge,
    signalsByCycle: [
      [{ symbol: "BTCUSDT", signal: "FLAT", score: 50, price: 60000 }],
      [{ symbol: "BTCUSDT", signal: "LONG", score: 83, price: 61250 }],
    ],
  });

  await bot.runOnce(); // baseline
  const second = await bot.runOnce();

  // Marking runs first on both cycles so entries are judged against a current
  // ledger, and the transition carries the confirming price.
  assert.deepEqual(bridge.calls.map((c) => c[0]), ["mark", "handle", "mark", "handle"]);
  const [, forwarded] = bridge.calls[3];
  assert.equal(forwarded.length, 1);
  assert.equal(forwarded[0].symbol, "BTCUSDT");
  assert.equal(forwarded[0].from, "FLAT");
  assert.equal(forwarded[0].to, "LONG");
  assert.equal(forwarded[0].price, 61250);
  assert.equal(second.tradeActions.length, 1);
  assert.equal(second.tradeActions[0].status, "dry-run");
});

test("a bridge failure costs the paper trade, not the alert", async () => {
  const bridge = recordingBridge({
    async handleTransitions() { throw new Error("ledger write failed"); },
  });
  const bot = makeBridgeBot({
    bridge,
    signalsByCycle: [
      [{ symbol: "ETHUSDT", signal: "FLAT", score: 50, price: 3000 }],
      [{ symbol: "ETHUSDT", signal: "SHORT", score: 80, price: 2900 }],
    ],
  });

  await bot.runOnce();
  const second = await bot.runOnce();

  assert.equal(second.screenerTransitions.length, 1, "the scan still reports its transition");
  assert.deepEqual(second.tradeActions, []);
});

test("no bridge configured leaves the scan exactly as it was", async () => {
  const bot = makeBridgeBot({
    bridge: undefined,
    signalsByCycle: [
      [{ symbol: "BTCUSDT", signal: "FLAT", score: 50, price: 60000 }],
      [{ symbol: "BTCUSDT", signal: "LONG", score: 83, price: 61250 }],
    ],
  });

  await bot.runOnce();
  const second = await bot.runOnce();
  assert.equal(second.screenerTransitions.length, 1);
  assert.deepEqual(second.tradeActions, []);
});

test("a breakout re-crossing within the cooldown is the same setup: one alert, one tracker entry", async (t) => {
  let clock = Date.UTC(2026, 0, 1, 12);
  t.mock.method(Date, "now", () => clock);
  const HOUR = 3_600_000;
  const breakout = { pattern: "Falling Wedge", bias: "bullish", breakoutCrossed: true, score: 60 };
  const rows = (close, pattern) => [{ symbol: "BTCUSDT", interval: "1h", candleCloseTime: close, pattern, divergence: null, chart: makeChart(100) }];
  const steps = [
    [0, null], // baseline cycle: recorded silently
    [1, breakout], // first break: alert
    [3, breakout], // refit re-cross 2 bars later: suppressed
    [5, { ...breakout, bias: "bearish" }], // a different direction is a different setup
    [8, breakout], // more than 6 bars after the first alert: alert again
  ];
  let i = -1;
  const patternSent = [];
  const logged = [];
  const bot = new SignalBotService({
    signalScreenerService: { async scanAll() { return []; } },
    patternScannerService: { async scanAll() { i += 1; const [h, p] = steps[i]; return rows(Date.UTC(2026, 0, 1, 0) + h * HOUR - 1, p); } },
    patternTrackerService: { async resolveDue() { return []; }, log(entry) { logged.push(entry); } },
    telegramService: recordingTelegram((kind, events) => { if (kind === "pattern") patternSent.push(...events); }),
    stateCache: new MemoryCache(),
    timeframes: ["4h"],
  });
  for (const [h] of steps) {
    clock = Date.UTC(2026, 0, 1, 0) + h * HOUR + 60_000;
    await bot.runOnce();
  }
  assert.deepEqual(logged.map((e) => e.bias), ["bullish", "bearish", "bullish"]);
  assert.equal(patternSent.length, 3);
});

// --- Scan loop health -------------------------------------------------------

function healthTelegram() {
  const notices = [];
  return {
    notices,
    configured: true,
    alertDeliveries: (messages) => messages,
    signalAlertMessages: () => [],
    patternAlertMessages: () => [],
    async sendAlertDelivery(text) {
      if (typeof text === "string") notices.push(text);
      return true;
    },
  };
}

function healthBot({ cache = new MemoryCache(), clock, screener, healthAlerts = true, telegram = healthTelegram() } = {}) {
  const bot = new SignalBotService({
    signalScreenerService: screener || { async scanAll() { return [{ symbol: "BTCUSDT", signal: "FLAT" }]; } },
    telegramService: telegram,
    stateCache: cache,
    timeframes: ["4h"],
    intervalMs: 15 * 60 * 1000,
    healthAlerts,
    now: () => clock.t,
  });
  return { bot, telegram, cache };
}

const MIN = 60 * 1000;

test("health: a finished scan reads ok, then stale once two intervals pass, with one notice", async () => {
  const clock = { t: Date.UTC(2026, 11, 20, 13, 0) };
  const { bot, telegram } = healthBot({ clock });
  assert.equal(bot.status().state, "disabled", "not started yet");
  try {
    await bot.start();
    assert.equal(bot.status().state, "ok");
    assert.equal(bot.status().lastFinishedAt, new Date(clock.t).toISOString());

    clock.t += 30 * MIN;
    assert.equal(bot.status().state, "ok", "one missed interval is within the margin");
    clock.t += 10 * MIN;
    assert.equal((await bot.checkHealth()).state, "stale");
    await bot.checkHealth();
    assert.equal(telegram.notices.length, 1, "one notice per outage, not one per check");
    assert.match(telegram.notices[0], /Scanning has stopped: no scan has finished since 2026-12-20 13:00 UTC/);
  } finally {
    bot.stop();
  }
});

test("health: a restart after downtime records the gap and says so once scanning resumes", async () => {
  const cache = new MemoryCache();
  const clock = { t: Date.UTC(2026, 11, 20, 13, 5) };
  const first = healthBot({ cache, clock });
  await first.bot.start();
  first.bot.stop();

  clock.t = Date.UTC(2026, 11, 21, 0, 30);
  const second = healthBot({ cache, clock });
  try {
    await second.bot.start();
    const health = second.bot.status();
    assert.equal(health.state, "ok");
    assert.deepEqual(health.lastGap, {
      from: "2026-12-20T13:05:00.000Z",
      to: "2026-12-21T00:30:00.000Z",
      durationMs: 11 * 60 * MIN + 25 * MIN,
    });
    assert.equal(second.telegram.notices.length, 1);
    assert.match(second.telegram.notices[0], /No scan ran from 2026-12-20 13:05 UTC to 2026-12-21 00:30 UTC \(11\.4 h\)/);

    // The gap survives the next restart too, so the page can keep naming it.
    const third = healthBot({ cache, clock });
    assert.equal(third.bot.status().lastGap.from, "2026-12-20T13:05:00.000Z");
  } finally {
    second.bot.stop();
  }
});

test("health: an old heartbeat alone does not read as running after a restart", async () => {
  const cache = new MemoryCache();
  const clock = { t: Date.UTC(2026, 11, 20, 13, 0) };
  const first = healthBot({ cache, clock });
  await first.bot.start();
  first.bot.stop();

  clock.t += 3 * 60 * MIN;
  let release;
  const screener = { scanAll: () => new Promise((resolve) => { release = () => resolve([]); }) };
  const second = healthBot({ cache, clock, screener });
  second.bot.start(); // its first scan is now in flight
  try {
    assert.equal(second.bot.status().state, "starting");
    clock.t += 40 * MIN;
    assert.equal((await second.bot.checkHealth()).state, "stuck");
    assert.match(second.telegram.notices[0], /a scan has been running since/);
    release();
  } finally {
    second.bot.stop();
  }
});

test("health: every token failing is a degraded scan, not a quiet one", async () => {
  const clock = { t: Date.UTC(2026, 11, 20, 13, 0) };
  const screener = { async scanAll() { return [{ symbol: "BTCUSDT", error: "fetch failed" }, { symbol: "ETHUSDT", error: "fetch failed" }]; } };
  const { bot } = healthBot({ clock, screener });
  try {
    await bot.start();
    const health = bot.status();
    assert.equal(health.state, "degraded");
    assert.equal(health.consecutiveErrorScans, 1);
    assert.match(health.lastErrors[0], /4h Directional Bias scan: all 2 token scans failed \(fetch failed\)/);
  } finally {
    bot.stop();
  }
});

test("health: notices stay off unless SIGNAL_BOT_HEALTH_ALERTS opts in", async () => {
  const clock = { t: Date.UTC(2026, 11, 20, 13, 0) };
  const { bot, telegram } = healthBot({ clock, healthAlerts: false });
  try {
    await bot.start();
    clock.t += 60 * MIN;
    assert.equal((await bot.checkHealth()).state, "stale");
    assert.equal(telegram.notices.length, 0);
  } finally {
    bot.stop();
  }
});
