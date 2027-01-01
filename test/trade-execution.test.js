"use strict";

// The execution, relative-strength and positioning layer on Active Trades.
// The contract that matters: levels always come from the card's own
// timeframe, and an input that is missing or fake never reads as a pass.
const test = require("node:test");
const assert = require("node:assert/strict");

const { TradeContextService, buildCard, buildEvidenceSides } = require("../src/services/trade-context");
const { buildExecution, buildRelativeStrength } = require("../src/services/trade-execution");
const { buildMarketState } = require("../src/services/market-state");
const { buildPlan, DecisionEngineService, VALID_INTERVALS } = require("../src/services/decision-engine");
const { TradingLabService } = require("../src/services/trading/trading-lab");
const { SignalScreenerService } = require("../src/services/signal-screener");
const { MemoryCache } = require("../src/services/cache");
const TradeGpt = require("../public/assets/js/trade-gpt.js");

const MS = { "15m": 900_000, "1h": 3_600_000, "4h": 14_400_000, "1D": 86_400_000, "1W": 604_800_000 };
const INTERVALS = Object.keys(MS);

function series(interval, { count = 60, start = 100, step = 0.5, spread = 1 } = {}) {
  const ms = MS[interval];
  const lastClose = Math.floor(Date.now() / ms) * ms;
  return Array.from({ length: count }, (_, i) => {
    const openTime = lastClose - (count - i) * ms;
    const close = start + step * i;
    return { openTime, open: close - step, high: close + spread, low: close - spread, close, volume: 1000, closeTime: openTime + ms - 1 };
  });
}

function screener(overrides = {}) {
  return {
    symbol: "SOLUSDT", signal: "LONG", score: 83, price: 129, rsi: 60, adx: 30, trendRegime: "TREND_UP",
    indicators: { macdBullish: true, aboveVwap: false, volumeAboveAverage: true, ema20AboveEma50: true, priceAboveEma200: true, bullishChecks: 5, bearishChecks: 2 },
    extreme: {
      dominant: "top", state: "WATCH",
      top: { score: 35, reasons: [{ label: "Upper BB excursion" }], metrics: { rsi: 71, zScore: 2.4, volumeRatio: 1.8, sweptLevel: 131.5 } },
      bottom: { score: 0, reasons: [] }, context: { setupType: "reversal top" },
    },
    ...overrides,
  };
}

const LIVE_FEEDS = {
  getCryptoPrices: async () => ({ live: true, items: [{ symbol: "BTC", changePercent: 3 }, { symbol: "ETH", changePercent: 3 }] }),
  getEquities: async () => ({ live: true, items: [{ symbol: "SPY", changePercent: 1 }, { symbol: "QQQ", changePercent: 1 }] }),
  getMacro: async () => ({ live: true, items: [{ symbol: "DXY", changePercent: -0.3 }] }),
  getCalendar: async () => ({ live: true, items: [] }),
};

async function liveMarket(overrides = {}) {
  const feeds = { ...LIVE_FEEDS, ...overrides };
  return buildMarketState({
    crypto: await feeds.getCryptoPrices(), equities: await feeds.getEquities(),
    macro: await feeds.getMacro(), calendar: await feeds.getCalendar(),
  });
}

function serviceFor(items, { marketDataService = LIVE_FEEDS, candles, openInterestService = null } = {}) {
  const requested = [];
  const service = new TradeContextService({
    watchlistService: { list: () => items },
    signalScreenerService: {
      scanToken: async (symbol) => screener({ symbol }),
      getCandles: async (symbol, interval) => {
        requested.push(`${symbol}:${interval}`);
        return candles ? candles(symbol, interval) : series(interval, { step: MS[interval] / 1e8 });
      },
    },
    patternScannerService: { scanToken: async (symbol, interval) => ({ symbol, interval, pattern: null, divergence: null, chart: null }) },
    openInterestService,
    marketDataService,
  });
  return { service, requested };
}

test("every tracked timeframe gets levels from its own candles, never 4h's", async () => {
  for (const interval of INTERVALS) {
    const { service, requested } = serviceFor([{ symbol: "SOLUSDT", interval }]);
    const { cards } = await service.list();
    const { execution } = cards[0];
    const expected = buildPlan({ symbol: "SOLUSDT", signal: "LONG", candles: series(interval, { step: MS[interval] / 1e8 }), price: 129 });
    assert.equal(execution.interval, interval);
    for (const key of ["trigger", "invalidation", "target", "riskReward", "atr"]) assert.equal(execution[key], expected[key], `${interval} ${key}`);
    if (interval !== "4h") assert.ok(!requested.some((r) => r.endsWith(":4h")), `${interval} must not read 4h candles`);
  }
});

test("the Decision Engine answers on the timeframe asked for and refuses the rest", async () => {
  const scanned = [];
  const engine = new DecisionEngineService({
    marketDataService: LIVE_FEEDS,
    signalScreenerService: { scanAll: async (interval) => { scanned.push(interval); return []; }, getCandles: async () => [] },
    cache: { getOrLoad: (_k, _t, load) => load() },
  });
  assert.deepEqual(VALID_INTERVALS, INTERVALS);
  for (const interval of INTERVALS) assert.equal((await engine.getDecision(interval)).interval, interval);
  assert.deepEqual(scanned, INTERVALS);
  assert.equal((await engine.getDecision()).interval, "4h", "no timeframe at all still means the default");
  await assert.rejects(engine.getDecision("5m"), (err) => err.statusCode === 400 && /Unsupported interval "5m"/.test(err.message));
});

test("Trading Lab still gets a market regime on clocks the engine does not plan", async () => {
  const asked = [];
  const lab = Object.create(TradingLabService.prototype);
  lab.decisionEngineService = { getDecision: async (interval) => { asked.push(interval); return { regime: { score: 80, label: "Risk-On" } }; } };
  for (const interval of ["5m", "15m", "1h", "1D"]) assert.equal((await lab.stateForInterval(interval)).regime, "TREND_UP");
  assert.deepEqual(asked, ["4h", "4h", "1h", "1D"]);
});

test("price is placed against the levels in both directions", () => {
  const candles = series("1h", { step: 0 }); // swings 99–101, so LONG 101/99/104 and SHORT 99/101/96
  const at = (signal, price) => buildExecution({ interval: "1h", screenerRow: screener({ signal, price }), candles, market: null }).priceStatus;
  assert.equal(at("LONG", 100), "WAITING");
  assert.equal(at("LONG", 102), "TRIGGERED");
  assert.equal(at("LONG", 98), "RANGE_BROKEN");
  assert.equal(at("LONG", 110), "TARGET_REACHED");
  assert.equal(at("SHORT", 100), "WAITING");
  assert.equal(at("SHORT", 98), "TRIGGERED");
  assert.equal(at("SHORT", 102), "RANGE_BROKEN");
  assert.equal(at("SHORT", 90), "TARGET_REACHED");
});

test("CLEAR needs live inputs; missing or placeholder ones are cautions", async () => {
  const run = (market, extra = {}) => buildExecution({ interval: "4h", screenerRow: screener(), candles: series("4h"), market, ...extra });
  const live = await liveMarket();
  assert.equal(run(live).state, "CLEAR");

  const none = run(null);
  assert.equal(none.state, "CAUTION");
  assert.ok(none.cautions.some((c) => /calendar unavailable/i.test(c)));
  assert.ok(none.cautions.some((c) => /regime not checked/i.test(c)));

  // A bearish-looking static seed must not block, and a bullish one must not clear.
  const seeded = run(await liveMarket({ getEquities: async () => ({ live: false, items: [{ symbol: "SPY", changePercent: -5 }, { symbol: "QQQ", changePercent: -5 }] }) }));
  assert.ok(seeded.cautions.some((c) => /regime not checked/i.test(c)));
  assert.ok(!seeded.cautions.some((c) => /risk-off/i.test(c)));

  assert.equal(run(live, { context: { state: "CONFLICT" } }).state, "CAUTION");
  assert.equal(run(live, { freshness: { state: "STALE" } }).state, "CAUTION");
});

test("no direction, no candles and a failed bias are three different answers", () => {
  const base = { interval: "4h", candles: series("4h"), market: null };
  assert.equal(buildExecution({ ...base, screenerRow: screener({ signal: "FLAT" }) }).state, "NO_PLAN");
  assert.equal(buildExecution({ ...base, screenerRow: screener(), candles: { error: "HTTP 429" } }).error, "HTTP 429");
  assert.equal(buildExecution({ ...base, screenerRow: { error: "down" } }).state, "UNAVAILABLE");
  assert.equal(buildExecution({ ...base, screenerRow: screener(), candles: series("4h", { count: 5 }) }).state, "UNAVAILABLE");
  assert.equal(buildExecution({ ...base, screenerRow: screener(), candles: undefined }), null);
});

test("relative strength compares the same candles, and never BTC with itself", () => {
  const candles = series("4h", { start: 100, step: 1 });
  const benchmarkCandles = series("4h", { start: 100, step: 0 });
  const args = { symbol: "SOLUSDT", interval: "4h", candles, benchmarkCandles };
  const rs = buildRelativeStrength(args);
  assert.equal(rs.state, "STRONGER");
  assert.equal(rs.window.diffPp, 14.39); // 139 → 159 against a flat BTC
  assert.equal(rs.last.diffPp, 0.63);
  assert.equal(buildRelativeStrength({ ...args, symbol: "BTCUSDT" }), null);
  // BTC missing the latest candle: no comparison rather than a shifted one.
  assert.match(buildRelativeStrength({ ...args, benchmarkCandles: benchmarkCandles.slice(0, -1) }).error, /matching candle/);
  assert.equal(buildRelativeStrength({ ...args, benchmarkCandles: { error: "HTTP 500" } }).error, "HTTP 500");
});

test("the card exposes the readings the engines already computed", () => {
  const card = buildCard({
    item: { symbol: "SOLUSDT", interval: "4h" },
    screenerRow: screener(),
    patternRow: {
      pattern: { pattern: "Bull Flag", bias: "bullish", status: "forming", score: 70, widthRatio: 0.7, impulseReturnPct: 6.2, volumeRatio: 0.8 },
      divergence: { type: "Regular Bearish", bias: "bearish", barsAgo: 2, priceDeltaPct: 1.4, rsiDelta: -5.1 },
    },
    rsiRow: {
      timeframes: ["1D", "4h", "1h"], values: { "1D": 60, "4h": 40, "1h": 50 }, previous: { "1D": 57, "4h": 42, "1h": 50.2 },
      states: { "1D": "weak-bullish", "4h": "weak-bearish", "1h": "neutral" },
    },
  });
  const { emaStructure, ema200, vwap, macd, volume } = card.directionalBias;
  assert.deepEqual([emaStructure, ema200, vwap, macd, volume], ["BULLISH", "ABOVE", "BELOW", "BULLISH", "CONFIRMED"]);
  assert.deepEqual(card.extremes.metrics, { rsi: 71, zScore: 2.4, volumeRatio: 1.8, sweptLevel: 131.5 });
  assert.equal(card.patterns.widthRatio, 0.7);
  assert.equal(card.patterns.divergenceRsiDelta, -5.1);
  assert.deepEqual(card.rsi.cells.map((c) => c.direction), ["rising", "falling", "flat"]);
  assert.deepEqual(card.rsi.agreement, { state: "MIXED", bullish: 1, bearish: 1, neutral: 1, total: 3, rising: 1, falling: 1 });
  assert.deepEqual(card.evidenceSides.bearish, ["Upper BB excursion", "Regular Bearish divergence", "Price below VWAP"]);
  assert.ok(card.evidenceSides.bullish.includes("Bull Flag · Forming"));
});

test("a failed engine contributes no evidence to either side", () => {
  assert.deepEqual(
    buildEvidenceSides({ directionalBias: { error: "x" }, extremes: { error: "x" }, patterns: { error: "x" }, openInterest: { error: "x" } }),
    { bullish: [], bearish: [] },
  );
});

test("funding and account ratio ask the venue that served the OI, and fail alone", async () => {
  const oiRow = { symbol: "SOLUSDT", source: { id: "bybit", label: "Bybit" }, states: {}, oiChange: {}, priceChange: {}, error: null };
  const asked = [];
  const { service } = serviceFor([{ symbol: "SOLUSDT", interval: "4h" }], {
    openInterestService: {
      row: async () => oiRow,
      positioning: async (symbol, opts) => {
        asked.push([symbol, opts.preferredId]);
        return { funding: { rate: 0.0001, source: { label: "Bybit" } }, longShort: null, errors: ["Long/short: no venue available"] };
      },
    },
  });
  const { cards } = await service.list();
  assert.deepEqual(asked, [["SOLUSDT", "bybit"]]);
  assert.deepEqual(cards[0].openInterest.funding, { ratePct: 0.01, source: "Bybit" });
  assert.equal(cards[0].openInterest.longShort, null);
  assert.match(cards[0].openInterest.positioningError, /Long\/short/);
  assert.deepEqual(cards[0].errors, []);
});

test("the market line survives dead feeds and counts down only to exact times", async () => {
  const items = [{ symbol: "SOLUSDT", interval: "4h" }];
  const dead = async () => { throw new Error("down"); };
  const { market, cards } = await serviceFor(items, {
    marketDataService: { getCryptoPrices: dead, getEquities: dead, getMacro: dead, getCalendar: dead },
  }).service.list();
  assert.equal(market.regime.degraded, true);
  assert.equal(market.news.available, false);
  assert.equal(cards[0].execution.state, "CAUTION");

  const at = new Date(Date.now() + 3 * 3_600_000).toISOString();
  const release = (extra) => ({ ...LIVE_FEEDS, getCalendar: async () => ({ live: true, items: [{ impact: "High", title: "CPI", at, ...extra }] }) });
  const exact = await serviceFor(items, { marketDataService: release({ precision: "exact", verified: true }) }).service.list();
  assert.deepEqual(exact.market.news.next, { title: "CPI", at });
  const assumed = await serviceFor(items, { marketDataService: release({ precision: "assumed" }) }).service.list();
  assert.deepEqual(assumed.market.news.next, { title: "CPI", at: null });
});

test("the GPT brief carries the levels, cautions and both sides", async () => {
  const { service } = serviceFor([{ symbol: "SOLUSDT", interval: "1W" }], { marketDataService: null });
  const brief = TradeGpt.buildBrief((await service.list()).cards[0]);
  assert.match(brief, /BULLISH levels on 1W: trigger/);
  assert.match(brief, /Caution: /);
  assert.match(brief, /Bullish evidence:\n- /);
  assert.match(brief, /Relative strength vs BTC:/);
});

test("price waiting beyond an ATR stop, inside the range, is not a broken setup", () => {
  // A 20-point range against a 2-point ATR puts the stop well inside it.
  const wide = series("1h", { step: 0 }).map((c, i) => (i === 45 ? { ...c, high: 110 } : i === 50 ? { ...c, low: 90 } : c));
  for (const [signal, waiting, broken] of [["LONG", 95, 89], ["SHORT", 105, 111]]) {
    const run = (price) => buildExecution({ interval: "1h", screenerRow: screener({ signal, price }), candles: wide, market: null });
    const plan = run(waiting);
    assert.ok(signal === "LONG" ? waiting < plan.invalidation : waiting > plan.invalidation, "price is past the ATR stop");
    assert.equal(plan.priceStatus, "WAITING");
    assert.equal(run(broken).priceStatus, "RANGE_BROKEN");
  }
});

test("sub-cent tokens keep distinct levels in the plan and in the GPT brief", () => {
  const scale = (c) => ({ ...c, open: c.open * 8.2e-8, high: c.high * 8.2e-8, low: c.low * 8.2e-8, close: c.close * 8.2e-8 });
  const plan = buildExecution({
    interval: "1h", screenerRow: screener({ symbol: "PEPEUSDT", price: 8.2e-6 }), candles: series("1h", { step: 0 }).map(scale), market: null,
  });
  assert.deepEqual([plan.trigger, plan.invalidation, plan.target], [0.000008282, 0.000008118, 0.000008528]);
  assert.ok(plan.riskPct > 1.9 && plan.riskPct < 2.1);
  const brief = TradeGpt.buildBrief({ symbol: "PEPEUSDT", interval: "1h", price: 8.2e-6, execution: plan });
  assert.match(brief, /trigger 0\.0000082820 \| invalidation 0\.0000081180/);
});

test("a side whose state is NONE is not evidence", () => {
  const sides = (state) => buildEvidenceSides({ directionalBias: {}, patterns: {}, extremes: { dominant: "top", state, reasons: ["Upper BB excursion"] } });
  assert.deepEqual(sides("NONE").bearish, []);
  assert.deepEqual(sides("WATCH").bearish, ["Upper BB excursion"]);
});

test("a card load downloads each candle series once, forced or not", async (t) => {
  const counts = {};
  const realFetch = global.fetch;
  t.after(() => { global.fetch = realFetch; });
  global.fetch = async (input) => {
    const url = new URL(input);
    const key = `${url.searchParams.get("symbol")}:${url.searchParams.get("interval")}`;
    counts[key] = (counts[key] || 0) + 1;
    const interval = { "4h": "4h", "15m": "15m", "1w": "1W" }[url.searchParams.get("interval")];
    await new Promise((resolve) => setTimeout(resolve, 5));
    const rows = series(interval, { count: 300, step: 0.1 })
      .map((c) => [c.openTime, c.open, c.high, c.low, c.close, c.volume, c.closeTime, "0", 1, "0", "0", "0"]);
    return { ok: true, status: 200, json: async () => rows };
  };
  const service = new TradeContextService({
    watchlistService: { list: () => [["BTCUSDT", "4h"], ["SOLUSDT", "4h"], ["ETHUSDT", "4h"], ["ETHUSDT", "15m"], ["ETHUSDT", "1W"]].map(([symbol, interval]) => ({ symbol, interval })) },
    signalScreenerService: new SignalScreenerService({ cache: new MemoryCache() }),
    patternScannerService: { scanToken: async () => ({ pattern: null, divergence: null, chart: null }) },
  });
  for (const force of [false, true]) {
    for (const key of Object.keys(counts)) delete counts[key];
    const { cards } = await service.list({ force });
    assert.deepEqual(cards.flatMap((card) => card.errors), []);
    assert.ok(cards.every((card) => card.execution.state !== "UNAVAILABLE"), "every card got its candles");
    assert.ok(Object.values(counts).every((n) => n === 1), `force=${force}: ${JSON.stringify(counts)}`);
  }
  for (const key of Object.keys(counts)) delete counts[key];
  await service.list();
  assert.deepEqual(counts, {}, "a repeat load is served from cache");
});

test("a bearish plan never targets a price at or below zero", () => {
  const plan = (low) => {
    const candles = series("1W", { step: 0 }).map((c, i) => (i === 50 ? { ...c, low } : c));
    return buildPlan({ symbol: "X", signal: "SHORT", candles, price: 100 });
  };
  const fallback = plan(45); // range 56 projects to -11; 1.5R does not
  assert.ok(fallback.target > 0);
  assert.equal(fallback.riskReward, 1.5);
  assert.ok(fallback.doNotTrade.some((c) => /not a chart level/.test(c)), "the fallback says what it is");
  assert.ok(!plan(95).doNotTrade.some((c) => /not a chart level/.test(c)), "an ordinary projected target does not");

  const candles = series("1W", { step: 0 }).map((c) => ({ ...c, high: 190, low: 40 }));
  const none = buildExecution({ interval: "1W", screenerRow: screener({ signal: "SHORT", price: 100 }), candles, market: null });
  assert.equal(none.target, null);
  assert.equal(none.riskReward, null);
  assert.equal(none.priceStatus, "WAITING");
  assert.ok(none.cautions.some((c) => /No realistic target/.test(c)));
});
