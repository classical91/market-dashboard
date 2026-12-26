"use strict";

// My Trades aggregates three engines onto one card. These cover the contract
// that matters: every tracked pair gets all three contexts on its own
// timeframe, disagreement is surfaced as disagreement rather than collapsed
// into an instruction, a dead engine degrades one section instead of the
// card, and nothing here re-derives an indicator or scans the universe.
const test = require("node:test");
const assert = require("node:assert");

const { TradeContextService, buildCard, classifyContext } = require("../src/services/trade-context");

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

function screenerRow({ symbol = "APTUSDT", signal = "LONG", score = 67, dominant = "top", state = "CONFIRMED", bottom = 15, top = 100, trendRegime = "TREND_UP", trend = "UPTREND" } = {}) {
  return {
    symbol,
    signal,
    score,
    price: 0.727,
    rsi: 58,
    adx: 30,
    trendRegime,
    extreme: {
      dominant,
      state,
      bottom: { score: bottom, reasons: [{ label: "Swing low swept" }] },
      top: { score: top, reasons: [{ label: "Swing high swept" }, { label: "Upper BB excursion" }, { label: "RSI overbought" }, { label: "Volume climax 2.1x" }] },
      context: { trend, setupType: "reversal top" },
    },
  };
}

function patternRow({ symbol = "APTUSDT", interval = "4h", pattern = "Rising Wedge", bias = "bearish", status = "forming", divergence = "Regular Bearish", divergenceBias = "bearish" } = {}) {
  return {
    symbol,
    label: symbol.replace(/USDT$/, ""),
    interval,
    pattern: pattern ? { pattern, bias, status, score: 71 } : null,
    divergence: divergence ? { type: divergence, bias: divergenceBias, barsAgo: 3 } : null,
    chart: null,
  };
}

/**
 * Records every engine call so a test can assert the aggregation never
 * reaches for a full-universe scan.
 */
function stubEngines({ screener = screenerRow(), pattern = patternRow() } = {}) {
  const calls = { screenerScanToken: [], patternScanToken: [], scanAll: 0 };
  return {
    calls,
    signalScreenerService: {
      async scanToken(symbol, interval, minChecks, opts) {
        calls.screenerScanToken.push({ symbol, interval, minChecks, opts });
        return typeof screener === "function" ? screener(symbol, interval) : { ...screener, symbol };
      },
      async scanAll() { calls.scanAll += 1; throw new Error("scanAll must not be used by the aggregation layer"); },
    },
    patternScannerService: {
      async scanToken(symbol, interval, opts) {
        calls.patternScanToken.push({ symbol, interval, opts });
        return typeof pattern === "function" ? pattern(symbol, interval) : { ...pattern, symbol, interval };
      },
      async scanAll() { calls.scanAll += 1; throw new Error("scanAll must not be used by the aggregation layer"); },
    },
  };
}

function serviceWith(items, engines = stubEngines()) {
  return {
    service: new TradeContextService({
      watchlistService: { list: () => items },
      signalScreenerService: engines.signalScreenerService,
      patternScannerService: engines.patternScannerService,
    }),
    engines,
  };
}

test("a tracked pair receives all three contexts on one card", async () => {
  const { service } = serviceWith([{ symbol: "APTUSDT", interval: "4h", label: "APT" }]);
  const { cards } = await service.list();

  assert.equal(cards.length, 1);
  const card = cards[0];
  assert.equal(card.symbol, "APTUSDT");
  assert.equal(card.interval, "4h");
  assert.equal(card.price, 0.727);

  assert.equal(card.directionalBias.bias, "BULLISH");
  assert.equal(card.directionalBias.score, 67);
  assert.equal(card.directionalBias.trendRegime, "TREND_UP");

  assert.equal(card.extremes.bottomScore, 15);
  assert.equal(card.extremes.topScore, 100);
  assert.equal(card.extremes.state, "CONFIRMED");
  assert.equal(card.extremes.dominant, "top");

  assert.equal(card.patterns.pattern, "Rising Wedge");
  assert.equal(card.patterns.status, "forming");
  assert.equal(card.patterns.divergence, "Regular Bearish");

  assert.ok(card.evidence.length, "the card carries supporting observations");
});

test("no combined score, and no buy/sell instruction, anywhere on the card", async () => {
  const { service } = serviceWith([{ symbol: "APTUSDT", interval: "4h" }]);
  const { cards } = await service.list();
  const card = cards[0];

  assert.ok(!("tradeScore" in card), "the three engines must not be averaged into one number");
  assert.ok(!("combinedScore" in card));
  assert.ok(!("recommendation" in card));
  assert.ok(!("action" in card));
  // The three scores stay independently visible instead.
  assert.equal(card.directionalBias.score, 67);
  assert.equal(card.extremes.topScore, 100);
  assert.equal(card.patterns.patternScore, 71);

  const serialized = JSON.stringify(card.context);
  assert.doesNotMatch(serialized, /\b(BUY|SELL|LONG|SHORT|ENTER|ENTRY)\b/i);
});

test("BULLISH bias with a confirmed top is a CONFLICT, not a long instruction", async () => {
  const { service } = serviceWith([{ symbol: "APTUSDT", interval: "4h" }]);
  const { cards } = await service.list();
  const { context } = cards[0];

  assert.equal(context.state, "CONFLICT");
  assert.match(context.summary, /bullish/i);
  assert.match(context.summary, /top-side extreme is confirmed/i);
});

test("BEARISH bias with a confirmed bottom is the mirror case", async () => {
  const engines = stubEngines({
    screener: screenerRow({ signal: "SHORT", score: 72, dominant: "bottom", state: "CONFIRMED", bottom: 91, top: 8, trendRegime: "TREND_DOWN", trend: "DOWNTREND" }),
    pattern: patternRow({ pattern: null, divergence: null }),
  });
  const { service } = serviceWith([{ symbol: "ETHUSDT", interval: "4h" }], engines);
  const { cards } = await service.list();
  const { context } = cards[0];

  assert.equal(context.state, "CONFLICT");
  assert.match(context.summary, /bearish/i);
  assert.match(context.summary, /bottom-side extreme is confirmed/i);
});

test("agreement reads as ALIGNED on both sides", async () => {
  const bullish = stubEngines({
    screener: screenerRow({ signal: "LONG", dominant: "bottom", state: "CONFIRMED", bottom: 88, top: 10 }),
    pattern: patternRow({ pattern: "Falling Wedge", bias: "bullish", status: "breakout", divergence: "Regular Bullish", divergenceBias: "bullish" }),
  });
  const bullishCards = (await serviceWith([{ symbol: "SOLUSDT", interval: "4h" }], bullish).service.list()).cards;
  assert.equal(bullishCards[0].context.state, "ALIGNED");
  assert.match(bullishCards[0].context.summary, /Bullish across/);

  const bearish = stubEngines({
    screener: screenerRow({ signal: "SHORT", dominant: "top", state: "CONFIRMED", bottom: 5, top: 92 }),
    pattern: patternRow({ pattern: "Rising Wedge", bias: "bearish", status: "breakout", divergence: "Regular Bearish", divergenceBias: "bearish" }),
  });
  const bearishCards = (await serviceWith([{ symbol: "XRPUSDT", interval: "4h" }], bearish).service.list()).cards;
  assert.equal(bearishCards[0].context.state, "ALIGNED");
  assert.match(bearishCards[0].context.summary, /Bearish across/);
});

test("a weak disagreement is MIXED rather than CONFLICT", () => {
  // A candidate extreme has exhaustion evidence but no confirmation trigger,
  // so it is not the hard stop a confirmed one is.
  const mixed = classifyContext({
    directionalBias: { bias: "BULLISH", signal: "LONG" },
    extremes: { dominant: "top", state: "CANDIDATE" },
    patterns: { patternBias: null, divergenceBias: null },
  });
  assert.equal(mixed.state, "MIXED");

  const conflict = classifyContext({
    directionalBias: { bias: "BULLISH", signal: "LONG" },
    extremes: { dominant: "top", state: "CONFIRMING" },
    patterns: { patternBias: null, divergenceBias: null },
  });
  assert.equal(conflict.state, "CONFLICT");
});

test("nothing to say on any engine is QUIET, not a false ALIGNED", () => {
  const quiet = classifyContext({
    directionalBias: { bias: "NEUTRAL", signal: "FLAT" },
    extremes: { dominant: null, state: "NONE" },
    patterns: { patternBias: null, divergenceBias: null },
  });
  assert.equal(quiet.state, "QUIET");
});

test("a missing Pattern Scanner result leaves the rest of the card intact", async () => {
  const engines = stubEngines({ pattern: patternRow({ pattern: null, divergence: null }) });
  const { service } = serviceWith([{ symbol: "APTUSDT", interval: "4h" }], engines);
  const { cards } = await service.list();

  assert.equal(cards[0].patterns.pattern, null);
  assert.equal(cards[0].patterns.divergence, null);
  assert.equal(cards[0].directionalBias.bias, "BULLISH");
  assert.equal(cards[0].extremes.topScore, 100);
  assert.deepEqual(cards[0].errors, [], "no pattern is not an error");
});

test("one upstream engine failing still renders the rest of the card", async () => {
  const engines = stubEngines();
  engines.signalScreenerService.scanToken = async () => { throw new Error("Binance klines HTTP 451"); };
  const { service } = serviceWith([{ symbol: "APTUSDT", interval: "4h" }], engines);
  const { cards } = await service.list();
  const card = cards[0];

  assert.equal(card.directionalBias.bias, null);
  assert.match(card.directionalBias.error, /451/);
  assert.match(card.extremes.error, /451|unavailable/i);
  // The engine that answered is still fully rendered.
  assert.equal(card.patterns.pattern, "Rising Wedge");
  assert.equal(card.patterns.divergence, "Regular Bearish");
  assert.ok(card.errors.length >= 1);
});

test("an engine returning its own error row degrades that section only", async () => {
  const engines = stubEngines({ screener: { symbol: "APTUSDT", error: "Not enough candle history for a stable signal yet" } });
  const { service } = serviceWith([{ symbol: "APTUSDT", interval: "4h" }], engines);
  const { cards } = await service.list();

  assert.match(cards[0].directionalBias.error, /Not enough candle history/);
  assert.equal(cards[0].patterns.pattern, "Rising Wedge");
});

test("each pair is scanned on its own tracked timeframe", async () => {
  const { service, engines } = serviceWith([
    { symbol: "APTUSDT", interval: "4h" },
    { symbol: "BTCUSDT", interval: "1D" },
    { symbol: "ETHUSDT", interval: "1h" },
  ]);
  const { cards } = await service.list();

  assert.deepEqual(cards.map((c) => `${c.symbol}:${c.interval}`), ["APTUSDT:4h", "BTCUSDT:1D", "ETHUSDT:1h"]);
  assert.deepEqual(
    engines.calls.screenerScanToken.map((c) => `${c.symbol}:${c.interval}`).sort(),
    ["APTUSDT:4h", "BTCUSDT:1D", "ETHUSDT:1h"],
  );
  assert.deepEqual(
    engines.calls.patternScanToken.map((c) => `${c.symbol}:${c.interval}`).sort(),
    ["APTUSDT:4h", "BTCUSDT:1D", "ETHUSDT:1h"],
  );
});

test("an empty watchlist costs no engine calls at all", async () => {
  const { service, engines } = serviceWith([]);
  const { cards, items } = await service.list();

  assert.deepEqual(cards, []);
  assert.deepEqual(items, []);
  assert.equal(engines.calls.screenerScanToken.length, 0);
  assert.equal(engines.calls.patternScanToken.length, 0);
});

test("aggregation never triggers a full-universe scan and never re-derives an indicator", async () => {
  const { service, engines } = serviceWith([
    { symbol: "APTUSDT", interval: "4h" },
    { symbol: "BTCUSDT", interval: "4h" },
  ]);
  await service.list();

  // Two tracked pairs: exactly one cached lookup per engine per pair, and no
  // scanAll — which would pull 25 symbols to display two.
  assert.equal(engines.calls.scanAll, 0);
  assert.equal(engines.calls.screenerScanToken.length, 2);
  assert.equal(engines.calls.patternScanToken.length, 2);

  // The service owns no indicator maths of its own.
  const source = require("node:fs").readFileSync(require.resolve("../src/services/trade-context.js"), "utf8");
  assert.doesNotMatch(source, /function (rsi|ema|sma|macd|bollinger|adx)/i);
  assert.doesNotMatch(source, /Math\.sqrt|BINANCE|fetch\(/);
});

test("buildCard composes without any service or network", () => {
  // The card model is pure, so the page's rendering contract can be tested
  // without engines at all.
  const card = buildCard({
    item: { symbol: "APTUSDT", interval: "4h", label: "APT" },
    screenerRow: screenerRow(),
    patternRow: patternRow(),
  });
  assert.equal(card.label, "APT");
  assert.equal(card.context.state, "CONFLICT");
  assert.ok(card.evidence.includes("Swing high swept"));
});

test("a surviving engine is not agreement: a broken one reads PARTIAL, never ALIGNED", async () => {
  // A silent pattern scan and a failed one must not look alike — claiming
  // alignment off one read would turn an outage into false confidence.
  const engines = stubEngines();
  engines.signalScreenerService.scanToken = async () => { throw new Error("Binance klines HTTP 451"); };
  const { service } = serviceWith([{ symbol: "ETHUSDT", interval: "4h" }], engines);
  const { cards } = await service.list();

  assert.equal(cards[0].context.state, "PARTIAL");
  assert.match(cards[0].context.summary, /only the pattern scan has a read/i);
  assert.match(cards[0].context.summary, /unavailable/i);
});

test("every engine down is PARTIAL, not QUIET", () => {
  const partial = classifyContext({
    directionalBias: { bias: null, error: "down" },
    extremes: { dominant: null, state: null, error: "down" },
    patterns: { patternBias: null, divergenceBias: null, error: "down" },
  });
  assert.equal(partial.state, "PARTIAL");
  assert.match(partial.summary, /Nothing to compare/);
});

test("a single read from healthy engines still counts as ALIGNED", () => {
  // Nothing erroring, nothing disagreeing — "nothing reads the other way" is
  // literally true here, unlike the outage case above.
  const aligned = classifyContext({
    directionalBias: { bias: "BULLISH", signal: "LONG" },
    extremes: { dominant: null, state: "NONE" },
    patterns: { patternBias: null, divergenceBias: null },
  });
  assert.equal(aligned.state, "ALIGNED");
});

test("evidence and errors do not repeat themselves", async () => {
  const engines = stubEngines({
    screener: {
      symbol: "SOLUSDT", signal: "LONG", score: 83, price: 110, rsi: 41, adx: 27, trendRegime: "TREND_UP",
      extreme: {
        dominant: "bottom", state: "CONFIRMED",
        bottom: { score: 88, reasons: [{ label: "Regular bullish divergence" }, { label: "Swing low swept" }] },
        top: { score: 10, reasons: [] },
        context: { trend: "UPTREND", setupType: "trend-pullback bottom" },
      },
    },
    pattern: patternRow({ pattern: null, divergence: "Regular Bullish", divergenceBias: "bullish" }),
  });
  const { service } = serviceWith([{ symbol: "SOLUSDT", interval: "1D" }], engines);
  const { cards } = await service.list();

  // Both engines report the same divergence; the card says it once.
  const divergenceLines = cards[0].evidence.filter((line) => /regular bullish divergence/i.test(line));
  assert.equal(divergenceLines.length, 1, "the same observation must not appear twice");

  const failing = stubEngines();
  failing.signalScreenerService.scanToken = async () => { throw new Error("Binance klines HTTP 451"); };
  const failedCards = (await serviceWith([{ symbol: "ETHUSDT", interval: "4h" }], failing).service.list()).cards;
  // One outage reaches both the bias and extremes sections, but reads once.
  assert.equal(failedCards[0].errors.length, 1);
});

test("every card carries the age of the data behind it, per engine", async () => {
  const now = Date.now();
  const engines = stubEngines({
    screener: { ...screenerRow(), candleCloseTime: now - 23 * MINUTE, computedAt: new Date(now - 2 * MINUTE).toISOString() },
    pattern: { ...patternRow(), candleCloseTime: now - 23 * MINUTE, scannedAt: new Date(now - 2 * MINUTE).toISOString() },
  });
  const { service } = serviceWith([{ symbol: "APTUSDT", interval: "4h" }], engines);
  const { cards } = await service.list();

  const freshness = cards[0].freshness;
  assert.equal(freshness.state, "FRESH");
  assert.match(freshness.summary, /4h candle closed 23m ago/);
  assert.match(freshness.summary, /context calculated 2m ago/);
  // The bias and the extremes are two readings of one screener row, so the
  // card tracks two clocks, not three.
  assert.deepEqual(freshness.sources.map((s) => s.key), ["screener", "patterns"]);
});

test("a stale engine is flagged by name while the rest of the card still renders", async () => {
  const now = Date.now();
  const engines = stubEngines({
    screener: { ...screenerRow(), candleCloseTime: now - 20 * MINUTE, computedAt: new Date(now - MINUTE).toISOString() },
    // The pattern scan's feed stopped advancing nine hours ago on a 4h chart.
    pattern: { ...patternRow(), candleCloseTime: now - 9 * HOUR, scannedAt: new Date(now - MINUTE).toISOString() },
  });
  const { service } = serviceWith([{ symbol: "APTUSDT", interval: "4h" }], engines);
  const { cards } = await service.list();
  const card = cards[0];

  assert.equal(card.freshness.state, "STALE");
  assert.match(card.freshness.staleReasons.join(" "), /Pattern scan/);
  // Stale data is still real data: the numbers stay on the card, labelled.
  assert.equal(card.patterns.pattern, "Rising Wedge");
  assert.equal(card.directionalBias.score, 67);
});

test("staleness never leaks into the context state", async () => {
  const now = Date.now();
  const engines = stubEngines({
    screener: { ...screenerRow(), candleCloseTime: now - 40 * HOUR, computedAt: new Date(now - 30 * HOUR).toISOString() },
    pattern: { ...patternRow(), candleCloseTime: now - 40 * HOUR, scannedAt: new Date(now - 30 * HOUR).toISOString() },
  });
  const { service } = serviceWith([{ symbol: "APTUSDT", interval: "4h" }], engines);
  const { cards } = await service.list();

  // Whether the engines agree and whether they are looking at current data
  // are separate questions — a stale CONFLICT is still a CONFLICT, and the
  // freshness flag is what tells the reader not to act on it yet.
  assert.equal(cards[0].freshness.state, "STALE");
  assert.equal(cards[0].context.state, "CONFLICT");
  assert.ok(!("freshness" in cards[0].context));
});

test("engines that report no timestamps degrade to UNKNOWN rather than FRESH", async () => {
  const { service } = serviceWith([{ symbol: "APTUSDT", interval: "4h" }]);
  const { cards } = await service.list();

  assert.equal(cards[0].freshness.state, "UNKNOWN");
  assert.match(cards[0].freshness.summary, /unknown/);
});

test("a dead engine's freshness is unknown, not stale, and not the card's verdict", async () => {
  const now = Date.now();
  const engines = stubEngines({
    pattern: { ...patternRow(), candleCloseTime: now - 30 * MINUTE, scannedAt: new Date(now - MINUTE).toISOString() },
  });
  engines.signalScreenerService.scanToken = async () => { throw new Error("Binance klines HTTP 451"); };
  const { service } = serviceWith([{ symbol: "ETHUSDT", interval: "4h" }], engines);
  const { cards } = await service.list();

  const screener = cards[0].freshness.sources.find((s) => s.key === "screener");
  assert.equal(screener.state, "UNKNOWN");
  assert.match(screener.reason, /unavailable/);
  assert.equal(cards[0].freshness.state, "FRESH", "the engine that answered really is current");
});

test("buildCard reads its clock from the caller, so one request dates every card alike", () => {
  const now = Date.UTC(2026, 8, 20, 12, 0, 0);
  const card = buildCard({
    item: { symbol: "BTCUSDT", interval: "1h" },
    screenerRow: { ...screenerRow({ symbol: "BTCUSDT" }), candleCloseTime: now - 10 * MINUTE, computedAt: new Date(now - MINUTE).toISOString() },
    patternRow: { ...patternRow({ symbol: "BTCUSDT", interval: "1h" }), candleCloseTime: now - 10 * MINUTE, scannedAt: new Date(now - MINUTE).toISOString() },
    now,
  });

  assert.equal(card.freshness.summary, "1h candle closed 10m ago · context calculated 1m ago");
});

function oiRow({ error = null } = {}) {
  if (error) return { symbol: "APTUSDT", error, states: {}, oiChange: {}, priceChange: {} };
  const states = {
    "15m": { state: "FLAT", label: "Quiet", tone: "quiet", meaning: "No meaningful change" },
    "1h": { state: "LONG_BUILDUP", label: "Long buildup", tone: "bull", meaning: "Price up, OI up" },
    "4h": { state: "SHORT_COVERING", label: "Short covering", tone: "cover", meaning: "Price up, OI down" },
    "24h": { state: "LONG_UNWIND", label: "Long unwind", tone: "unwind", meaning: "Price down, OI down" },
  };
  return {
    symbol: "APTUSDT",
    source: { label: "Binance USDT-M" },
    states,
    oiChange: { "15m": 0.1, "1h": 1.2, "4h": -2.5, "24h": -4 },
    priceChange: { "15m": 0, "1h": 0.8, "4h": 1.5, "24h": -3 },
    oiUsd: 120e6,
    oiUsdBasis: "venue",
    spike: { isSpike: true, direction: "DOWN", changePct: -2.5, zScore: -3.1 },
    freshness: { state: "FRESH" },
    error: null,
  };
}

function rsiRow() {
  return {
    timeframes: ["1W", "1D", "4h", "1h"],
    timeframeLabels: { "1W": "1W", "1D": "1D", "4h": "4H", "1h": "1H" },
    values: { "1W": 55.2, "1D": 61, "4h": 72.4, "1h": null },
    states: { "1W": "weak-bullish", "1D": "weak-bullish", "4h": "bullish", "1h": null },
    errors: { "1W": null, "1D": null, "4h": null, "1h": "Only 3 closed 1H bars" },
    average: null,
    averageState: null,
    averageAvailable: 3,
    averageRequired: 4,
    error: null,
  };
}

test("open interest and multi-timeframe RSI land on the card when wired in", async () => {
  const engines = stubEngines();
  const calls = { oi: [], rsi: [] };
  const service = new TradeContextService({
    watchlistService: { list: () => [{ symbol: "APTUSDT", interval: "4h" }] },
    signalScreenerService: engines.signalScreenerService,
    patternScannerService: engines.patternScannerService,
    openInterestService: { async row(symbol, opts) { calls.oi.push({ symbol, opts }); return oiRow(); } },
    rsiMatrixService: { async tokenRow(symbol) { calls.rsi.push(symbol); return rsiRow(); } },
  });
  const { cards } = await service.list();
  const card = cards[0];

  assert.deepEqual(calls.oi.map((c) => c.symbol), ["APTUSDT"]);
  assert.deepEqual(calls.rsi, ["APTUSDT"]);

  // The OI horizon follows the card's timeframe.
  assert.equal(card.openInterest.horizon, "4h");
  assert.equal(card.openInterest.state.state, "SHORT_COVERING");
  assert.equal(card.openInterest.oiChangePct, -2.5);
  assert.equal(card.openInterest.horizons.length, 4);
  assert.equal(card.openInterest.spike.direction, "DOWN");

  assert.deepEqual(card.rsi.cells.map((c) => c.value), [55.2, 61, 72.4, null]);
  assert.equal(card.rsi.cells[3].error, "Only 3 closed 1H bars");
  assert.equal(card.rsi.average, null, "an incomplete AVG is reported as missing, not averaged over fewer timeframes");

  // Neither engine is folded into the agreement state.
  const withoutExtras = buildCard({ item: { symbol: "APTUSDT", interval: "4h" }, screenerRow: screenerRow(), patternRow: patternRow() });
  assert.deepEqual(card.context, withoutExtras.context);
});

test("daily cards read the 24h OI horizon", () => {
  const card = buildCard({ item: { symbol: "APTUSDT", interval: "1D" }, screenerRow: screenerRow(), patternRow: patternRow(), oiRow: oiRow() });
  assert.equal(card.openInterest.horizon, "24h");
  assert.equal(card.openInterest.state.label, "Long unwind");
});

test("a failed OI or RSI engine degrades only its own section", async () => {
  const engines = stubEngines();
  const service = new TradeContextService({
    watchlistService: { list: () => [{ symbol: "APTUSDT", interval: "4h" }] },
    signalScreenerService: engines.signalScreenerService,
    patternScannerService: engines.patternScannerService,
    openInterestService: { async row() { return oiRow({ error: "No venue returned open interest" }); } },
    rsiMatrixService: { async tokenRow() { throw new Error("binance down"); } },
  });
  const { cards } = await service.list();
  const card = cards[0];
  assert.equal(card.openInterest.error, "No venue returned open interest");
  assert.equal(card.rsi.error, "binance down");
  assert.equal(card.directionalBias.bias, "BULLISH");
  assert.ok(card.errors.includes("binance down"));
});

test("without the optional engines the card keeps its original sections", async () => {
  const { service } = serviceWith([{ symbol: "APTUSDT", interval: "4h" }]);
  const { cards } = await service.list();
  assert.equal(cards[0].openInterest, null);
  assert.equal(cards[0].rsi, null);
  assert.deepEqual(cards[0].errors, []);
});

// --- Changed since last scan -------------------------------------------

const os = require("node:os");
const fsp = require("node:fs");
const nodePath = require("node:path");
const { TradeObservationStore } = require("../src/services/trade-observations");

const BAR_A = Date.UTC(2026, 9, 16, 4, 0, 0) - 1;
const BAR_B = BAR_A + 4 * HOUR;

function timestamped(row, candle, key = "computedAt") {
  return { ...row, candleCloseTime: candle, [key]: new Date(candle + MINUTE).toISOString() };
}

function serviceWithStore(items, engines, dataDir) {
  return new TradeContextService({
    watchlistService: { list: () => items },
    signalScreenerService: engines.signalScreenerService,
    patternScannerService: engines.patternScannerService,
    observationStore: new TradeObservationStore({ dataDir, logger: { error() {} } }),
  });
}

test("changes persist across a restart, keyed by symbol and timeframe", async () => {
  const dataDir = fsp.mkdtempSync(nodePath.join(os.tmpdir(), "trade-context-"));
  try {
    const items = [{ symbol: "APTUSDT", interval: "4h" }];
    const atBarA = stubEngines({
      screener: timestamped(screenerRow({ state: "WATCH" }), BAR_A),
      pattern: timestamped(patternRow({ divergence: null }), BAR_A, "scannedAt"),
    });
    const first = await serviceWithStore(items, atBarA, dataDir).list();
    assert.equal(first.cards[0].changes.state, "FIRST_OBSERVATION");

    // A brand new service instance, as after a deploy: the baseline comes off
    // disk rather than starting over and calling everything a first look.
    const atBarB = stubEngines({
      screener: timestamped(screenerRow({ state: "CONFIRMED" }), BAR_B),
      pattern: timestamped(patternRow({ divergence: "Regular Bearish" }), BAR_B, "scannedAt"),
    });
    const second = await serviceWithStore(items, atBarB, dataDir).list();
    const changes = second.cards[0].changes;
    assert.equal(changes.state, "CHANGED");
    assert.equal(changes.lines.find((l) => l.kind === "EXTREME").text, "TOP WATCH → TOP CONFIRMED");
    assert.equal(changes.lines.find((l) => l.kind === "DIVERGENCE").label, "NEW");
  } finally {
    fsp.rmSync(dataDir, { recursive: true, force: true });
  }
});

test("the same pair on two timeframes keeps separate histories", async () => {
  const dataDir = fsp.mkdtempSync(nodePath.join(os.tmpdir(), "trade-context-"));
  try {
    const items = [{ symbol: "APTUSDT", interval: "4h" }, { symbol: "APTUSDT", interval: "1h" }];
    const engines = stubEngines({
      screener: (symbol, interval) => timestamped(screenerRow({ state: interval === "4h" ? "WATCH" : "CONFIRMED" }), BAR_A),
      pattern: (symbol, interval) => timestamped({ ...patternRow(), interval }, BAR_A, "scannedAt"),
    });
    await serviceWithStore(items, engines, dataDir).list();

    const stored = new TradeObservationStore({ dataDir, logger: { error() {} } }).read();
    assert.deepEqual(Object.keys(stored).sort(), ["APTUSDT:1h", "APTUSDT:4h"]);
    assert.equal(stored["APTUSDT:4h"].screener.values.extremeState, "WATCH");
    assert.equal(stored["APTUSDT:1h"].screener.values.extremeState, "CONFIRMED");
  } finally {
    fsp.rmSync(dataDir, { recursive: true, force: true });
  }
});

test("untracking a pair drops its history rather than resuming it later", async () => {
  const dataDir = fsp.mkdtempSync(nodePath.join(os.tmpdir(), "trade-context-"));
  try {
    const engines = stubEngines({
      screener: timestamped(screenerRow(), BAR_A),
      pattern: timestamped(patternRow(), BAR_A, "scannedAt"),
    });
    await serviceWithStore([{ symbol: "APTUSDT", interval: "4h" }, { symbol: "ETHUSDT", interval: "4h" }], engines, dataDir).list();
    await serviceWithStore([{ symbol: "APTUSDT", interval: "4h" }], engines, dataDir).list();

    const stored = new TradeObservationStore({ dataDir, logger: { error() {} } }).read();
    assert.deepEqual(Object.keys(stored), ["APTUSDT:4h"], "a pair the reader stopped following is not kept forever");
  } finally {
    fsp.rmSync(dataDir, { recursive: true, force: true });
  }
});

test("an unreadable store costs the change block and nothing else", async () => {
  // This test asserts FRESH against the real clock, so its candle closed
  // minutes ago rather than at the fixed BAR_A, which ages into STALE.
  const justClosed = Date.now() - 10 * MINUTE;
  const engines = stubEngines({
    screener: timestamped(screenerRow(), justClosed),
    pattern: timestamped(patternRow(), justClosed, "scannedAt"),
  });
  const unreadable = { statusCode: 503 };
  const service = new TradeContextService({
    watchlistService: { list: () => [{ symbol: "APTUSDT", interval: "4h" }] },
    signalScreenerService: engines.signalScreenerService,
    patternScannerService: engines.patternScannerService,
    observationStore: {
      read() { const err = new Error("trade-observations.json is unreadable"); Object.assign(err, unreadable); throw err; },
      write() { throw new Error("must not write over an unreadable store"); },
    },
  });

  const { cards } = await service.list();
  // Losing transitions is not a reason to blank a page of live market context.
  assert.equal(cards[0].changes.state, "UNAVAILABLE");
  assert.match(cards[0].changes.error, /unavailable/i);
  assert.equal(cards[0].directionalBias.score, 67);
  assert.equal(cards[0].context.state, "CONFLICT");
  assert.equal(cards[0].freshness.state, "FRESH");
});

test("without a store wired in, cards simply carry no change section", async () => {
  const { service } = serviceWith([{ symbol: "APTUSDT", interval: "4h" }]);
  const { cards } = await service.list();
  assert.equal(cards[0].changes, undefined);
  assert.equal(cards[0].context.state, "CONFLICT");
});

// --- Execution & risk, evidence sides, bias checks --------------------------

const { buildExecution, splitEvidence } = require("../src/services/trade-context");

const INTERVAL_MS = { "15m": 15 * MINUTE, "1h": HOUR, "4h": 4 * HOUR, "1D": 24 * HOUR, "1W": 7 * 24 * HOUR };

/** Closed candles swinging between base - amp and base + amp, plus the live bar. */
function rangeCandles(interval, { base = 100, amp = 2, count = 40 } = {}) {
  const step = INTERVAL_MS[interval];
  const liveOpen = Date.now() - step / 2;
  return Array.from({ length: count + 1 }, (_, i) => {
    const openTime = liveOpen - (count - i) * step;
    const live = i === count;
    return {
      openTime, closeTime: openTime + step - 1, open: base, close: base, volume: 1,
      // A wild live bar: if it ever reached the levels they would be obvious.
      high: live ? base * 10 : base + amp, low: live ? base / 10 : base - amp,
    };
  });
}

test("every tracked timeframe gets levels from its own candles", async () => {
  const bases = { "15m": 100, "1h": 200, "4h": 300, "1D": 400, "1W": 500 };
  const engines = stubEngines({ screener: (symbol, interval) => ({ ...screenerRow(), symbol, price: bases[interval] }) });
  const asked = [];
  engines.signalScreenerService.getCandles = async (symbol, interval) => {
    asked.push(interval);
    return rangeCandles(interval, { base: bases[interval] });
  };
  const items = Object.keys(bases).map((interval) => ({ symbol: "APTUSDT", interval }));
  const { cards } = await serviceWith(items, engines).service.list();

  assert.deepEqual(asked.sort(), Object.keys(bases).sort());
  assert.equal(cards.length, 5);
  for (const card of cards) {
    const base = bases[card.interval];
    // Levels around another interval's base would mean a silent 4h fallback.
    assert.equal(card.execution.trigger, base + 2, card.interval);
    assert.equal(card.execution.invalidation, base - 2, card.interval);
    assert.equal(card.execution.target, base + 8, card.interval);
    assert.equal(card.execution.state, "WAITING");
  }
});

test("a bearish plan mirrors a bullish one and tracks where price is", () => {
  const candles = rangeCandles("4h");
  const at = (signal, price) => buildExecution({ screenerRow: { symbol: "X", signal, price }, candles });
  const short = at("SHORT", 100);
  assert.deepEqual([short.trigger, short.invalidation, short.target], [98, 102, 92]);
  assert.equal(short.distanceToTriggerPercent, -2);
  assert.deepEqual([100, 97, 91, 103].map((p) => at("SHORT", p).state), ["WAITING", "TRIGGERED", "TARGET_REACHED", "RANGE_BROKEN"]);
  assert.deepEqual([100, 103, 109, 97].map((p) => at("LONG", p).state), ["WAITING", "TRIGGERED", "TARGET_REACHED", "RANGE_BROKEN"]);
  assert.ok(!("tradeable" in short), "no all-clear without regime and news inputs");
});

test("a pullback past an ATR stop is still a wait until the range itself breaks", () => {
  const candles = rangeCandles("4h", { amp: 1 });
  // One deep low makes the range wider than 2.5 ATR, so the stop is ATR-based.
  candles[candles.length - 15].low = 80;
  const at = (price) => buildExecution({ screenerRow: { signal: "LONG", price }, candles });
  const plan = at(90);
  assert.ok(plan.invalidation > 90, "price sits below the ATR stop");
  assert.equal(plan.state, "WAITING");
  assert.equal(at(79).state, "RANGE_BROKEN");
});

test("a neutral, broken or short-history card gets no invented levels", async () => {
  const flat = buildExecution({ screenerRow: { signal: "FLAT", price: 100 }, candles: rangeCandles("4h") });
  assert.equal(flat.state, "NO_BIAS");
  assert.equal(flat.trigger, undefined);
  assert.equal(flat.atrPercent, 4);
  assert.equal(buildExecution({ screenerRow: { error: "down" }, candles: [] }).state, "NO_BIAS");
  assert.match(buildExecution({ screenerRow: { signal: "LONG", price: 100 }, candles: rangeCandles("1W", { count: 5 }) }).error, /Not enough/);

  const engines = stubEngines();
  engines.signalScreenerService.getCandles = async () => { throw new Error("klines down"); };
  const { cards } = await serviceWith([{ symbol: "APTUSDT", interval: "4h" }], engines).service.list();
  assert.equal(cards[0].execution.error, "klines down");
  assert.equal(cards[0].directionalBias.bias, "BULLISH", "the rest of the card survives");
});

test("sub-cent tokens keep distinct levels", () => {
  const plan = buildExecution({
    screenerRow: { signal: "LONG", price: 0.0000123 },
    candles: rangeCandles("4h", { base: 0.0000123, amp: 0.0000002 }),
  });
  assert.equal(plan.trigger, 0.0000125);
  assert.equal(plan.invalidation, 0.0000121);
});

test("evidence is split for and against the bias, or by lean when there is none", () => {
  const extremes = { reasons: ["Swing high swept"], dominant: "top", state: "CONFIRMED" };
  const patterns = { pattern: "Falling Wedge", patternBias: "bullish", status: "forming" };
  const long = splitEvidence({ directionalBias: { signal: "LONG", trendRegime: "TREND_UP" }, extremes, patterns });
  assert.deepEqual(long.supporting, ["Falling Wedge · Forming", "EMA structure bullish"]);
  assert.deepEqual(long.opposing, ["Swing high swept"]);

  const flat = splitEvidence({ directionalBias: { signal: "FLAT", trendRegime: "MIXED" }, extremes, patterns });
  assert.equal(flat.reference, null);
  assert.deepEqual([flat.supporting, flat.opposing], [[], []]);
  assert.deepEqual(flat.bearish, ["Swing high swept"]);
  assert.deepEqual(flat.neutral, ["EMA structure mixed"]);
});

test("the bias breakdown reports the screener's own checks", () => {
  const indicators = { rsi: 58, macdBullish: false, aboveVwap: true, volumeAboveAverage: true, ema20AboveEma50: true, priceAboveEma200: true };
  const build = (interval) => buildCard({ item: { symbol: "APTUSDT", interval }, screenerRow: { ...screenerRow(), indicators }, patternRow: patternRow() }).directionalBias.checks;
  const checks = Object.fromEntries(build("4h").map((c) => [c.key, c]));
  assert.equal(checks.macd.direction, "bearish");
  assert.equal(checks.ema200.direction, "bullish");
  assert.equal(checks.volume.direction, null, "volume counts for both sides, so it leans neither way");
  assert.equal(checks.volume.confirmed, true);
  assert.match(build("1W").find((c) => c.key === "vwap").detail, /this bar only/);
});
