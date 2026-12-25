"use strict";

const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { PersistentReporterCache } = require("../src/services/persistent-cache");
const { BacktestService } = require("../src/services/trading/backtest");
const { makeTradingConfig } = require("../src/services/trading/config");
const { CandleLiveResearchRunner, DemoTradingService } = require("../src/services/trading/live-research-runner");
const { DEFAULT_ARCHIVED_TRIALS, PROFILES, getProfile, profileFor, assertProfilesCover } = require("../src/services/trading/profiles");
const { planTrade } = require("../src/services/trading/risk");
const { getStrategy, listStrategies } = require("../src/services/trading/strategies");
const { WINDOW_BARS } = require("../src/services/trading/strategies/candle-strategy");
const { TradingLabService } = require("../src/services/trading/trading-lab");

const QUIET = { log() {}, warn() {}, error() {} };
const TRIAL_2 = getProfile("trial-2").strategyIds;
const TRIAL_3 = getProfile("trial-3").strategyIds;
const HOUR = 3_600_000;

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "profiles-"));
}

function makeLab(config = {}) {
  const lab = new TradingLabService({ dataDir: tempDir(), config: makeTradingConfig(config) });
  lab.stateForInterval = async () => ({});
  return lab;
}

// A seeded walk with drifting trends, so every kind of strategy finds setups.
function walk(count, seed = 7) {
  let state = seed;
  const rand = () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
  const start = Math.floor(Date.now() / HOUR) * HOUR - (count + 10) * 4 * HOUR;
  let price = 2;
  let drift = 0;
  return Array.from({ length: count }, (_, i) => {
    drift = drift * 0.97 + (rand() - 0.5) * 0.004;
    const calm = Math.sin(i / 12) > 0 ? 1 : 0.3;
    const open = price;
    const close = open * (1 + drift + (rand() - 0.5) * 0.05 * calm);
    const wick = open * 0.02 * calm;
    price = close;
    return {
      openTime: start + i * 4 * HOUR,
      closeTime: start + (i + 1) * 4 * HOUR - 1,
      open,
      close,
      high: Math.max(open, close) + wick * rand(),
      low: Math.min(open, close) - wick * rand(),
      volume: 1000 + rand() * 4000,
    };
  });
}

test("every strategy belongs to exactly one profile", () => {
  assertProfilesCover(listStrategies().map((s) => s.id));
  assert.throws(() => assertProfilesCover(["not_in_a_profile"]), /missing from every profile/);
  for (const strategy of listStrategies()) assert.equal(strategy.profileId, profileFor(strategy.id).id);
  assert.equal(PROFILES[0].id, "trial-1");
  assert.ok(PROFILES[0].strategyIds.includes("mindset_v1"), "the first trial stays on the record");
});

test("every Trial 2 card can show an archive result", () => {
  const { results } = getProfile("trial-2").archiveTest;
  assert.deepEqual(Object.keys(results).sort(), [...TRIAL_2].sort());
});

test("each profile's accounts watch that profile's timeframes", () => {
  const service = new DemoTradingService({
    tradingLabService: makeLab(), candleSource: {}, symbols: ["BTCUSDT"], timeframes: ["1m"], logger: QUIET,
  });
  assert.deepEqual(service.statusFor("mindset_v1").timeframesWatched, ["1m"]);
  for (const id of TRIAL_3) assert.deepEqual(service.statusFor(id).timeframesWatched, ["4h"], id);
  for (const id of TRIAL_2) assert.deepEqual(service.statusFor(id).timeframesWatched, ["4h", "1D"], id);
});

test("Trial 2 pays fees by default, and a deployment's own rates win", () => {
  const lab = makeLab({ takerFeeRate: 0, slippageRate: 0 });
  assert.equal(lab.strategyLedger("mindset_v1").config.takerFeeRate, 0);
  assert.equal(lab.strategyLedger("connors_rsi2_v1").config.takerFeeRate, 0.0006);
  const custom = makeLab({ takerFeeRate: 0.001, slippageRate: 0 });
  assert.equal(custom.strategyLedger("connors_rsi2_v1").config.takerFeeRate, 0.001);
});

test("a cheap coin gets a real stop and targets, not one-decimal rounding", () => {
  for (const price of [97000, 2.1834, 0.1234, 0.0000123]) {
    const long = planTrade({ symbol: "X", direction: "LONG", entryPrice: price, atr: price * 0.005, sizeMultiplier: 1, config: makeTradingConfig() });
    assert.ok(long.stopLoss < price && price < long.tp1 && long.tp1 < long.tp2, `LONG at ${price}`);
    const short = planTrade({ symbol: "X", direction: "SHORT", entryPrice: price, atr: price * 0.005, sizeMultiplier: 1, config: makeTradingConfig() });
    assert.ok(short.stopLoss > price && price > short.tp1 && short.tp1 > short.tp2, `SHORT at ${price}`);
    assert.ok(Math.abs((price - long.stopLoss) / price - 0.0075) < 0.0001, `stop distance at ${price}`);
  }
});

// Force a known release in both directions with all confirmations present.
function releases(count) {
  return walk(count).map((bar, i) => {
    const spike = i % 100 === 40;
    const sign = i % 200 === 40 ? 1 : -1;
    const close = spike ? 100 + sign * 12 : 100;
    return { ...bar, open: 100, close, high: Math.max(close, 100) + 1, low: Math.min(close, 100) - 1,
      volume: spike ? 200 : 100, quoteVolume: spike ? 20000 : 10000,
      takerBuyQuote: spike ? 10000 + sign * 5000 : 5000 };
  });
}

test("Trial 3 compares the original signal with independent filters and refuses missing flow", () => {
  const bars = releases(200);
  const read = (id, i = 140) => getStrategy(id).evaluate(bars, i);
  assert.equal(read("squeeze_breakout_v1").signal, "SHORT");
  for (const id of TRIAL_3) assert.equal(read(id).signal, "SHORT");
  bars[140].takerBuyQuote = null;
  for (const id of TRIAL_3) {
    const needsFlow = id === "trial3_flow_v1" || id === "trial3_combined_v1";
    const result = read(id);
    assert.equal(result.signal, needsFlow ? "FLAT" : "SHORT");
    assert.equal(result.indicators.trial3.delta, null);
    if (needsFlow) assert.equal(result.stopHint, null);
  }
  bars[140].takerBuyQuote = 15000;
  assert.equal(read("trial3_flow_v1").signal, "FLAT");
  bars[140].volume = 149;
  assert.equal(read("trial3_volume_v1").signal, "FLAT");
  assert.equal(read("trial3_control_v1").signal, "SHORT");
});

test("Trial 3 suspends new entries at the realized high-water drawdown and keeps earlier trials isolated", () => {
  const { checkAccountSafety } = require("../src/services/trading/account-safety");
  const lab = makeLab({ accountSize: 20000, maxRiskPerTrade: 0.01, dailyLossLimitPct: 3 });
  const ledger = lab.strategyLedger(TRIAL_3[0]);
  const check = () => checkAccountSafety({ config: ledger.config, riskState: ledger.getRiskState() });
  assert.equal(ledger.config.riskUsdPerTrade, 50);
  assert.equal(ledger.getAccount().startingBalance, 10000);
  assert.equal(lab.strategyLedger("squeeze_breakout_v1").config.riskUsdPerTrade, 200);
  ledger.creditAccount(-200);
  assert.equal(check().code, "DAILY_LOSS_LIMIT");
  ledger.creditAccount(1200);
  ledger.creditAccount(-1100);
  ledger.creditAccount(1100);
  assert.equal(check().code, "DRAWDOWN_LIMIT");
  assert.equal(lab.strategyLedger(TRIAL_3[1]).getAccount().balance, 10000);
  assert.deepEqual(Object.keys(getProfile("trial-3").archiveTest.results), TRIAL_3);
});

for (const id of [...TRIAL_2, ...TRIAL_3]) {
  const sample = TRIAL_3.includes(id) ? releases : walk;
  test(`${id} cannot see the future, and reads the same live as in a long replay`, () => {
    const bars = sample(700);
    const strategy = getStrategy(id);
    const directions = new Set();
    for (let i = WINDOW_BARS; i < bars.length; i += 1) {
      const full = strategy.evaluate(bars, i, {});
      directions.add(full.signal);
      assert.deepEqual(full, strategy.evaluate(bars.slice(0, i + 1), i, {}));
      const live = bars.slice(Math.max(0, i - 499), i + 1);
      assert.deepEqual(full, strategy.evaluate(live, live.length - 1, {}));
      if (full.signal !== "FLAT") {
        const sign = full.signal === "LONG" ? 1 : -1;
        assert.ok(sign * (full.price - full.stopHint) > 0 && sign * (full.targetHint - full.price) > 0);
      }
    }
    assert.ok(directions.size > 1, "the fixture must actually trigger the strategy");
  });

  test(`${id} makes the same trades live as in a demo-mode backtest`, async () => {
    const bars = sample(480);
    const config = makeTradingConfig();
    const strategy = getStrategy(id);
    const replay = await new BacktestService({ config }).run({
      symbol: "XRPUSDT", interval: "4h", candles: bars, strategy: id, executionMode: "demo", costScenario: "baseline",
    });

    const lab = makeLab();
    let feed = [];
    const states = new Map();
    const runner = new CandleLiveResearchRunner({
      definition: strategy, tradingLabService: lab, symbol: "XRPUSDT", timeframe: "4h", logger: QUIET,
      candleSource: { getCandles: async () => feed },
      stateCache: { get: (key) => states.get(key), set: (key, value) => states.set(key, value) },
    });
    for (let i = replay.warmupBars - 1; i < bars.length; i += 1) {
      feed = bars.slice(0, i + 1);
      assert.notEqual((await runner.runOnce()).status, "error");
    }

    const shape = (t) => [t.openedAt, t.closedAt, t.direction, t.closeReason, t.entryPrice, t.exitPrice, t.rMultiple];
    const live = lab.strategyLedger(id).getHistory().map(shape);
    assert.ok(live.length > 0, "the fixture must close at least one trade");
    assert.deepEqual(live, replay.trades.map(shape));
    if (TRIAL_3.includes(id)) {
      const first = lab.strategyLedger(id).getHistory()[0];
      assert.equal(first.riskUsd, 50);
      assert.equal(first.meta.trial3.volume, true);
      assert.deepEqual(first.meta.trial3, replay.trades[0].meta.trial3);
    }
  });
}

test("a market too quiet to pay for fees is refused", () => {
  const bars = walk(700).map((b) => ({ ...b }));
  const strategy = getStrategy("ibs_reversion_v1");
  let refused = 0;
  for (let i = WINDOW_BARS; i < bars.length; i += 1) {
    const strict = strategy.evaluate(bars, i, { options: { minAtrPct: 20 } });
    assert.equal(strict.signal, "FLAT");
    if (strict.reasons.some((r) => /too small to pay for fees/.test(r))) refused += 1;
  }
  assert.ok(refused > 0);
});

test("bad options are refused", () => {
  const strategy = getStrategy("connors_rsi2_v1");
  assert.equal(strategy.validateOptions({}), null);
  assert.match(strategy.validateOptions({ oversold: 90 }), /oversold/);
  assert.match(strategy.validateOptions({ allowShorts: "yes" }), /true or false/);
});

test("runners on two timeframes do not manage each other's positions", async () => {
  const bars = walk(300);
  const lab = makeLab();
  const position = lab.strategyLedger("money_flow_v1").openPosition({
    symbol: "XRPUSDT", direction: "LONG", size: 10, entryPrice: 2, stopLoss: 1000, tp1: 2000, tp2: 2000, riskUsd: 100,
    executionOwner: "live-research", meta: { strategy: "money_flow_v1", timeframe: "4h", executionMode: "native" },
    openedAt: bars[200].closeTime,
  });
  const states = new Map();
  const make = (timeframe) => new CandleLiveResearchRunner({
    definition: getStrategy("money_flow_v1"), tradingLabService: lab, symbol: "XRPUSDT", timeframe, logger: QUIET,
    candleSource: { getCandles: async () => bars },
    stateCache: { get: (key) => states.get(key), set: (key, value) => states.set(key, value) },
  });
  await make("1D").runOnce();
  assert.deepEqual(lab.strategyLedger("money_flow_v1").getOpenPositions().map((p) => p.id), [position.id]);
  // Its stop is above the market, so its own runner closes it immediately.
  await make("4h").runOnce();
  assert.equal(lab.strategyLedger("money_flow_v1").getOpenPositions().length, 0);
});

test("a runner with no new candle due does not fetch", async () => {
  let fetches = 0;
  const bars = walk(300).map((b) => ({ ...b, openTime: b.openTime + 40 * HOUR, closeTime: b.closeTime + 40 * HOUR }));
  const closed = bars.filter((b) => b.closeTime < Date.now());
  const states = new Map();
  const runner = new CandleLiveResearchRunner({
    definition: getStrategy("money_flow_v1"), tradingLabService: makeLab(), symbol: "XRPUSDT", timeframe: "4h", logger: QUIET,
    candleSource: { getCandles: async () => { fetches += 1; return closed; } },
    stateCache: { get: (key) => states.get(key), set: (key, value) => states.set(key, value) },
  });
  await runner.runOnce();
  assert.equal((await runner.runOnce()).status, "waiting");
  assert.equal(fetches, 1);
});

test("a batch writes the cache file once and still lands every key", async () => {
  const file = path.join(tempDir(), "state.json");
  const cache = new PersistentReporterCache(file);
  let writes = 0;
  const save = cache._save.bind(cache);
  cache._save = (...args) => { writes += 1; return save(...args); };
  await cache.batch(async () => {
    for (let i = 0; i < 50; i += 1) cache.set(`k${i}`, i, 60_000);
    assert.equal(cache.get("k3"), 3);
  });
  assert.equal(writes, 1);
  assert.equal(new PersistentReporterCache(file).get("k49"), 49);
});

test("Trial 5 has a full comparison and enables only the qualifying 4h retest", () => {
  const p = getProfile("trial-5");
  const service = new DemoTradingService({ tradingLabService: makeLab(), candleSource: {}, symbols: ["BTCUSDT"], logger: QUIET });
  assert.equal(p.strategyIds.length, 12);
  const bars = walk(600);
  for (const id of [...p.controls, ...p.strategyIds]) {
    assert.deepEqual(Object.keys(p.validation[id]), ["15m", "1h", "4h"]);
    if (p.controls.includes(id)) continue;
    const strategy = getStrategy(id);
    const allowed = Object.keys(p.validation[id]).filter(tf => p.validation[id][tf].qualified);
    assert.deepEqual(service.runnersFor(id).map(r => r.timeframe), allowed);
    assert.equal(strategy.supportsLiveResearch, id === "trial5_don_retest");
    for (const index of [440, 455, 510]) {
      assert.deepEqual(strategy.evaluate(bars, index), strategy.evaluate(bars.slice(index - 419, index + 1), 419));
    }
  }
});

test("Trial 5 enters only after a fresh Donchian break and a successful retest", () => {
  const bars = walk(330).map(b => ({ ...b, open: 100, high: 101, low: 99, close: 100 }));
  const strategy = getStrategy("trial5_don_retest");
  Object.assign(bars[328], { high: 104, close: 103 });
  Object.assign(bars[329], { open: 103, high: 104, low: 101, close: 102 });
  assert.equal(strategy.evaluate(bars, 328).signal, "FLAT");
  const read = strategy.evaluate(bars, 329);
  assert.equal(read.signal, "LONG");
  assert.equal(read.price, 102);
  bars[329].low = 102;
  assert.equal(strategy.evaluate(bars, 329).signal, "FLAT");
});

test("Trials 1 and 5 start archived, and a saved preference overrides that", () => {
  const dataDir = tempDir();
  const create = () => new TradingLabService({ dataDir, archivedTrials: DEFAULT_ARCHIVED_TRIALS });
  const first = create();
  assert.deepEqual(first.profiles().filter((p) => p.archived).map((p) => p.id), ["trial-1", "trial-5"]);
  assert.throws(() => first.archive.guard("trial5_don_retest"), /Archived trial/);
  first.archive.set("trial-5", false);
  assert.equal(create().archive.has("trial5_don_retest"), false);
});

test("archive preferences survive restarts and a reactivated trial stays active", () => {
  const dataDir = tempDir();
  const create = () => new TradingLabService({ dataDir, archivedTrials: ["trial-1"] });
  const first = create();
  assert.equal(first.archive.has("mindset_v1"), true);
  first.archive.set("trial-1", false);
  first.archive.set("trial-5", true);
  const second = create();
  assert.equal(second.archive.has("mindset_v1"), false);
  assert.equal(second.archive.has("trial5_don_retest"), true);
});
