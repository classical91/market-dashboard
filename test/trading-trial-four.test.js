"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { getProfile, profileRiskConfig } = require("../src/services/trading/profiles");
const { makeTradingConfig } = require("../src/services/trading/config");
const { getStrategy, listStrategies } = require("../src/services/trading/strategies");
const { aggregateClosedHtf } = require("../src/services/trading/strategies/bb-mean-reversion-v4");
const { BacktestService } = require("../src/services/trading/backtest");
const profile = getProfile("trial-4");

function sample() {
  return Array.from({ length: 520 }, (_, i) => {
    const close = 100 + Math.sin(i / 3) + (i % 20 === 0 ? 5 : 0);
    return { openTime: i * 900000, closeTime: (i + 1) * 900000 - 1,
      open: close - 0.1, close, high: close + 2, low: close - 2, volume: 100 };
  });
}

test("Trial 4 keeps all 24 results, requires validation and shares Trial 3 risk limits", () => {
  assert.equal(profile.strategyIds.length, 8);
  const base = makeTradingConfig();
  for (const id of profile.strategyIds) {
    const meta = listStrategies().find(s => s.id === id);
    assert.equal(meta.liveResearchEligible, false);
    assert.equal(meta.scannerEligible, false);
    assert.equal(meta.realMoneyEligible, false);
    assert.deepEqual(profileRiskConfig(id, base), profileRiskConfig("trial3_control_v1", base));
    assert.deepEqual(Object.keys(profile.validation[id]), ["15m", "1h", "4h"]);
    for (const result of Object.values(profile.validation[id])) {
      assert.equal(result.qualified, false);
      assert.equal(result.trades === 0, result.average === null);
    }
  }
});

test("only completed higher candles are used", () => {
  const bars = sample();
  assert.deepEqual(aggregateClosedHtf(bars.slice(0, 7), "1h"), [bars[3].close]);
  assert.deepEqual(aggregateClosedHtf(bars.slice(0, 16), "4h"), [bars[15].close]);
});

test("Trial 4 evaluates the same signals with future candles withheld and a bounded history", () => {
  const bars = sample();
  for (const id of profile.strategyIds) {
    const strategy = getStrategy(id);
    assert.ok(strategy.evaluate(bars, 318).error);
    assert.ok(strategy.evaluate(bars, 450, { interval: "1m" }).error);
    const ctx = { interval: "15m" };
    const a = strategy.evaluate(bars, 480, ctx);
    assert.equal(a.error, null, id);
    assert.equal(a.strategy, id);
    assert.deepEqual(a, strategy.evaluate(bars.slice(61, 481), 419, ctx));
  }
});

test("EMA control preserves entry rules and the trailing stop cannot loosen", () => {
  const bars = sample().slice(0, 400);
  const control = getStrategy("trial4_ema_control_v1");
  const original = getStrategy("ema_vwap_rsi_v1");
  for (let i = 320; i < bars.length; i++) {
    assert.deepEqual(control.evaluate(bars, i), { ...original.evaluate(bars, i), strategy: control.id });
  }
  const trail = getStrategy("trial4_ema_trail_v1");
  assert.equal(trail.managePosition(bars, 390, { direction: "LONG", stopLoss: 99 }).stopLoss, 99);
  assert.equal(trail.managePosition(bars, 390, { direction: "SHORT", stopLoss: 101 }).stopLoss, 101);
});

test("BB control uses the original 4h rules and counts the time stop from the actual entry", () => {
  const bars = sample().map((b, i) => ({ ...b, openTime: i * 14400000, closeTime: (i + 1) * 14400000 - 1 }));
  const control = getStrategy("trial4_bb_control_v1");
  const original = getStrategy("bb_mean_reversion_v4");
  const ctx = { interval: "4h" };
  assert.deepEqual(control.evaluate(bars, 390, ctx), { ...original.evaluate(bars, 390, ctx), strategy: control.id });
  const pos = { requestedEntryPrice: 100, openedAt: new Date(bars[440].closeTime).toISOString(), direction: "LONG" };
  assert.equal(control.managePosition(bars, 454, pos, ctx).closeAtMarket, false);
  assert.equal(control.managePosition(bars, 455, pos, ctx).closeAtMarket, true);
});

test("Trial 4 replay handles the complete profile without touching forward accounts", async () => {
  const service = new BacktestService({ config: makeTradingConfig(), signalScreenerService: { getCandles: async () => sample() } });
  const run = await service.compare({ symbol: "BTCUSDT", interval: "15m", strategies: profile.strategyIds,
    executionMode: "demo", costScenario: "baseline" });
  assert.equal(run.results.length, 8);
  assert.ok(run.results.every(r => r.startingBalance === 10000));
});
