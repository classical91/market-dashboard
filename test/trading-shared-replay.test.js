"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { runSharedReplay, seededRandom, shuffled } = require("../src/services/trading/shared-replay");
const { BacktestService } = require("../src/services/trading/backtest");
const { makeTradingConfig } = require("../src/services/trading/config");
const { getCostScenario } = require("../src/services/trading/cost-scenarios");
const { multiMarketConfig } = require("../src/services/trading/profiles");
const { getStrategy } = require("../src/services/trading/strategies");
const { TradingLabService } = require("../src/services/trading/trading-lab");
const { buildReport, spread } = require("../scripts/shared-replay");

const HOUR4 = 4 * 60 * 60 * 1000;
const START = Date.UTC(2026, 0, 1);

// A repeatable random walk with enough trend and range to trigger entries.
function walk(seed, count = 900) {
  const random = seededRandom(seed);
  let price = 100;
  let drift = 0;
  return Array.from({ length: count }, (_, i) => {
    if (i % 40 === 0) drift = (random() - 0.5) * 0.012;
    const open = price;
    price = Math.max(1, open * (1 + drift + (random() - 0.5) * 0.02));
    return {
      openTime: START + i * HOUR4, closeTime: START + (i + 1) * HOUR4 - 1,
      open, close: price, high: Math.max(open, price) * (1 + random() * 0.006), low: Math.min(open, price) * (1 - random() * 0.006),
      volume: 100 + random() * 200, quoteVolume: 1e4, takerBuyQuote: 5e3,
    };
  });
}

function flat(count = 80) {
  return Array.from({ length: count }, (_, i) => ({
    openTime: START + i * HOUR4, closeTime: START + (i + 1) * HOUR4 - 1,
    open: 100, close: 100, high: 101, low: 99, volume: 100,
  }));
}

// Signals long on chosen bars with fixed native levels.
function scripted(on, extra = {}) {
  return {
    id: "scripted", name: "Scripted", version: "1", requiredWarmupBars: 0,
    evaluate: (bars, index) => ({
      signal: on.includes(index) ? "LONG" : "FLAT", price: bars[index].close, error: null,
      reasons: [], indicators: {}, confidence: null, stopHint: 90, targetHint: 120,
    }),
    ...extra,
  };
}

const comparable = (t) => ({
  symbol: t.symbol, direction: t.direction, openedAt: t.openedAt, closedAt: t.closedAt, size: t.initialSize,
  entry: t.entryPrice, exit: t.exitPrice, reason: t.closeReason, pnl: t.realizedPnl, r: t.rMultiple,
});

test("a one-market shared replay reproduces the ordinary backtest trade for trade", async () => {
  // Between them: fixed exits, a trailing stop and strategy-managed exits.
  for (const strategy of ["trial5_don_retest", "trial5_don_trail", "donchian_breakout_v1", "connors_rsi2_v1"]) {
    let compared = 0;
    for (const seed of [1, 2, 3]) {
      const candles = walk(seed);
      const shared = await runSharedReplay({
        markets: [{ symbol: "BTCUSDT", candles }], strategy, warmupBars: 320, config: makeTradingConfig(),
      });
      const single = await new BacktestService({ config: makeTradingConfig() }).run({
        symbol: "BTCUSDT", candles, interval: "4h", strategy, warmupBars: 320, executionMode: "demo", costScenario: "baseline",
      });
      assert.deepEqual(shared.trades.map(comparable), single.trades.map(comparable), strategy);
      assert.deepEqual(shared.equityCurve.map((p) => p.equity), single.equityCurve.map((p) => p.equity), strategy);
      assert.equal(shared.signals, single.signals.length);
      compared += shared.trades.length;
    }
    assert.ok(compared > 0, `${strategy} never traded, so nothing was compared`);
  }
});

test("markets compete for one account's position slots", async () => {
  const markets = ["A", "B", "C", "D", "E", "F"].map((symbol) => ({ symbol, candles: flat() }));
  const run = await runSharedReplay({ markets, strategy: scripted([65]), config: makeTradingConfig() });
  assert.equal(run.limits.maxOpenPositions, 4);
  assert.equal(run.signals, 6);
  assert.equal(run.peakOpenPositions, 4);
  assert.deepEqual(run.refusals, { MAX_OPEN_POSITIONS: 2 });
  assert.deepEqual(run.openAtEnd.map((p) => p.symbol), ["A", "B", "C", "D"]);
  assert.equal(new Set(run.openAtEnd.map((p) => p.id)).size, 4);
});

test("losses in different markets add up in one drawdown and one loss limit", async () => {
  const crash = () => flat().map((bar, i) => (i === 66 ? { ...bar, open: 95, low: 80, close: 85, high: 96 } : bar));
  const one = await runSharedReplay({ markets: [{ symbol: "A", candles: crash() }], strategy: scripted([65]), config: makeTradingConfig() });
  const three = await runSharedReplay({
    // The day's losses are booked at bar 66, so the signal at 67 meets them.
    markets: ["A", "B", "C"].map((symbol) => ({ symbol, candles: crash() })), strategy: scripted([65, 67]), config: makeTradingConfig(),
  });
  assert.equal(three.trades.length, 3);
  assert.ok(Math.abs(three.maxDrawdownPct - 3 * one.maxDrawdownPct) < 0.05, `${three.maxDrawdownPct} vs ${one.maxDrawdownPct}`);
  assert.equal(three.refusals.DAILY_LOSS_LIMIT || three.refusals.CONSECUTIVE_LOSSES, 3);
});

test("entry order is repeatable per seed and changes which trades are taken", async () => {
  const markets = ["A", "B", "C", "D", "E", "F"].map((symbol) => ({ symbol, candles: flat() }));
  const held = async (entrySeed) =>
    (await runSharedReplay({ markets, strategy: scripted([65]), entrySeed, config: makeTradingConfig() })).openAtEnd.map((p) => p.symbol);
  assert.deepEqual(await held(7), await held(7));
  const sets = new Set();
  for (let seed = 1; seed <= 6; seed += 1) sets.add((await held(seed)).sort().join());
  assert.ok(sets.size > 1);
  assert.deepEqual(shuffled([1, 2, 3, 4], seededRandom(3)).sort(), [1, 2, 3, 4]);
});

test("a market without enough candles is listed as excluded, and a later listing joins in", async () => {
  const run = await runSharedReplay({
    markets: [
      { symbol: "OLD", candles: flat(200) },
      { symbol: "NEW", candles: flat(200).slice(100) },
      { symbol: "TINY", candles: flat(20) },
    ],
    strategy: scripted([65]), config: makeTradingConfig(),
  });
  assert.deepEqual(run.markets, ["OLD", "NEW"]);
  assert.equal(run.excluded[0].symbol, "TINY");
  const opened = Object.fromEntries(run.openAtEnd.map((p) => [p.symbol, Date.parse(p.openedAt)]));
  assert.equal(opened.NEW - opened.OLD, 100 * HOUR4);
});

test("bad input is refused rather than replayed", async () => {
  const config = makeTradingConfig();
  const strategy = scripted([65]);
  const market = { symbol: "A", candles: flat() };
  await assert.rejects(runSharedReplay({ markets: [], strategy, config }), /at least one market/);
  await assert.rejects(runSharedReplay({ markets: [market, market], strategy, config }), /only once/);
  await assert.rejects(runSharedReplay({ markets: [market], strategy, config, costScenario: "nope" }), /Unknown cost scenario/);
  const repeated = flat();
  repeated.splice(70, 0, { ...repeated[70], close: 100.5 });
  await assert.rejects(runSharedReplay({ markets: [{ symbol: "A", candles: repeated }], strategy, config }), /time order/);
});

test("the replay uses the limits the live demo account runs under", async () => {
  const config = makeTradingConfig();
  const lab = new TradingLabService({ config, dataDir: require("node:fs").mkdtempSync(require("node:path").join(require("node:os").tmpdir(), "shared-replay-")) });
  for (const id of ["trial5_don_retest", "donchian_breakout_v1"]) {
    const live = lab.accountConfigFor(id);
    const { limits } = await runSharedReplay({ markets: [{ symbol: "A", candles: walk(1, 400) }], strategy: getStrategy(id), config });
    assert.equal(limits.maxOpenPositions, live.maxOpenPositions);
    assert.equal(limits.riskPerTradePct, live.maxRiskPerTrade * 100);
    assert.equal(limits.totalRiskPct, live.maxTotalRisk * 100);
  }
  assert.equal(multiMarketConfig(config).maxOpenPositions, 4);
  assert.equal(getCostScenario("baseline").fundingRate8h, 0);
});

test("the report separates what the one account took from what it missed", () => {
  const shared = (seed, trades, netReturnPct) => ({
    strategy: "s", period: 0, label: "P", seed, trades, netReturnPct, maxDrawdownPct: 1, peakOpenPositions: 1,
    refusals: { MAX_OPEN_POSITIONS: seed }, haltedAt: null, limits: {}, excluded: [], caveats: [],
  });
  const [row] = buildReport([
    { strategy: "s", period: 0, label: "P", seed: "isolated", worstMarketDrawdownPct: 1, trades: [{ key: "a", r: 2 }, { key: "b", r: -1 }] },
    shared(1, [{ key: "a", r: 2 }], 1),
    shared(3, [{ key: "b", r: -1 }], -1),
  ]);
  assert.equal(row.sharedAccount.meanMissedTrades, 1);
  assert.equal(row.sharedAccount.missedExpectancyR, 0.5);
  assert.equal(row.sharedAccount.profitableOrders, 1);
  assert.deepEqual(row.sharedAccount.meanRefusals, { MAX_OPEN_POSITIONS: 2 });
  assert.deepEqual(spread([3, 1, 2, 4]), { low: 1, median: 2.5, high: 4 });
});
