"use strict";

// Shared-account replay: one strategy, many markets, ONE account.
//
// BacktestService.run() gives every market its own $10,000, so pooling twenty
// runs describes twenty accounts that never compete for capital or lose money
// together. A live demo account is one ledger watching all of them. This replays
// that: one balance, one risk budget, one set of loss limits, with every
// market's candles merged onto a single clock.
//
// Entries, fills, sizing and safety limits are the existing ones (tryOpen and
// PaperTradingService); nothing here reimplements them. A test asserts that a
// one-market replay reproduces run() trade for trade.
//
// Order of work at each candle close:
//   1. every market's open position meets its own bar (stop before target);
//   2. strategies are asked for entries, market by market;
//   3. strategy-managed exits and trailing stops are applied.
// A slot freed in step 1 can be reused in step 2. One freed in step 3 cannot be
// until the next close, as in run().
//
// When more markets signal at one close than the account has room for, WHO GOES
// FIRST decides which trades exist. Live, that is whichever candle fetch returns
// first, so there is no single right answer: `entrySeed` shuffles the order at
// each close, and replaying several seeds shows how much of a result is luck.

const { getTradingConfig } = require("./config");
const { getCostScenario, costCaveats } = require("./cost-scenarios");
const { costSummary } = require("./run-summary");
const { multiMarketConfig, profileRiskConfig } = require("./profiles");
const { PaperTradingService, MemoryStorage } = require("./paper-trader");
const { replayOrderForPositions } = require("./replay-order");
const { buildRegimeSeries, classifyAt } = require("./regime");
const { maxDrawdownPct } = require("./benchmark");
const { getStrategy, warmupFor, assertValidOptions } = require("./strategies");
const { BacktestService, resolveStrategy, buildContextSeries, contextAtBar, MIN_WARMUP_BARS } = require("./backtest");

const CONTEXT_OPTIONS = { breakoutLookback: 20, trendFast: 21, trendSlow: 55, macdFast: 12, macdSlow: 26, macdSignal: 9 };

function badRequest(message) {
  return Object.assign(new Error(message), { statusCode: 400, expose: true });
}

// Small seeded generator (mulberry32), so a shuffled replay is repeatable.
function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled(items, random) {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Replay one strategy across `markets` ([{ symbol, candles }]) on one account.
 *
 * Always uses "demo" execution: the strategy decides and only the account's own
 * safety limits refuse a trade, which is the contract live demo accounts run.
 * `entrySeed: null` offers entries in the order the markets were given.
 */
async function runSharedReplay({
  markets,
  strategy,
  interval = "4h",
  options = {},
  warmupBars = MIN_WARMUP_BARS,
  costScenario = "baseline",
  entrySeed = null,
  config = getTradingConfig(),
} = {}) {
  const definition = typeof strategy === "string" ? getStrategy(strategy) : strategy;
  if (!definition || definition.supportsBacktest === false) throw badRequest("Shared replay needs a candle strategy");
  assertValidOptions(definition, options);
  if (!Array.isArray(markets) || !markets.length) throw badRequest("Shared replay needs at least one market");
  if (new Set(markets.map((m) => m.symbol)).size !== markets.length) throw badRequest("Each market may appear only once");

  const { takerFeeRate, slippageRate, fundingRate8h } = getCostScenario(costScenario);
  const runConfig = profileRiskConfig(definition.id, {
    ...multiMarketConfig(config), takerFeeRate, slippageRate, fundingRate8h,
  });
  const resolved = resolveStrategy(definition);
  const service = new BacktestService({ config: runConfig });
  const opts = { ...CONTEXT_OPTIONS, ...options };
  const warmup = Math.max(warmupBars, warmupFor(definition, options));

  // One entry per market, and one shared clock built from every tradeable close.
  // A market listed later simply joins when its own warmup is done.
  const excluded = [];
  const books = [];
  const closes = new Map();
  for (const { symbol, candles } of markets) {
    const bars = (candles || []).filter((c) => [c.high, c.low, c.close].every(Number.isFinite));
    if (bars.length <= warmup + 1) {
      excluded.push({ symbol, reason: `Needs more than ${warmup + 1} candles, got ${bars.length}` });
      continue;
    }
    const book = {
      symbol, bars,
      series: buildContextSeries(bars, opts),
      regimeSeries: buildRegimeSeries(bars),
      runtime: { lastStopBarByDirection: {} },
    };
    books.push(book);
    for (let i = warmup; i < bars.length; i += 1) {
      const at = bars[i].closeTime;
      if (i > warmup && !(at > bars[i - 1].closeTime)) throw badRequest(`${symbol} candles are not in time order`);
      if (!closes.has(at)) closes.set(at, []);
      closes.get(at).push({ book, index: i, bar: bars[i] });
    }
  }
  if (!books.length) throw badRequest("No market has enough candles for a shared replay");
  const timeline = [...closes.keys()].sort((a, b) => a - b);

  const trader = new PaperTradingService({
    book: "shared-replay", config: runConfig, storage: new MemoryStorage(), clock: timeline[0],
  });
  const random = entrySeed === null ? null : seededRandom(entrySeed);
  const refusals = {};
  const refused = [];
  const equityCurve = [];
  let signals = 0;
  let opened = 0;
  let haltedAt = null;

  const openOn = (symbol) => trader.getOpenPositions().filter((p) => p.symbol === symbol);

  for (const at of timeline) {
    trader.setClock(at);
    const due = closes.get(at);

    for (const { book, index, bar } of due) {
      const held = openOn(book.symbol);
      if (!held.length) continue;
      for (const price of replayOrderForPositions(held, bar).prices) {
        const events = await trader.updatePositions({ [book.symbol]: price }, { only: [book.symbol], at });
        for (const event of events) {
          if (event.type !== "STOP_HIT") continue;
          const closed = trader.getHistory().find((trade) => trade.id === event.positionId);
          const beyond = closed.direction === "LONG" ? bar.close <= closed.stopLoss : bar.close >= closed.stopLoss;
          if (beyond) book.runtime.lastStopBarByDirection[closed.direction] = index;
        }
      }
    }

    for (const { book, index } of random ? shuffled(due, random) : due) {
      const { symbol, bars } = book;
      const context = contextAtBar(bars, opts, { index, series: book.series });
      const signal = resolved.evaluate({
        bars, index, context, options: opts, symbol, interval, strategyRuntime: book.runtime,
      });
      const direction = signal.signal;
      if (direction !== "LONG" && direction !== "SHORT") continue;
      signals += 1;
      const outcome = service.tryOpen({
        trader, symbol, direction, context, interval, signal, at,
        strategyId: definition.id,
        allowCounterTrend: definition.tradesCounterTrend === true,
        executionMode: "demo",
        config: runConfig,
        regimeRead: classifyAt(bars, index, { series: book.regimeSeries }),
        entryBarIndex: index,
      });
      if (!outcome.opened) {
        const code = outcome.code || "OTHER";
        refusals[code] = (refusals[code] || 0) + 1;
        refused.push({ at, symbol, direction, code, reason: outcome.reasons[outcome.reasons.length - 1] });
        if (code === "DRAWDOWN_LIMIT" && haltedAt === null) haltedAt = at;
        continue;
      }
      opened += 1;
      // Ledger ids are a millisecond plus three random digits. Several markets
      // can open within one real millisecond here, and a repeated id would send
      // a close to the wrong market, so each position gets a sequential one.
      const positions = trader.getPositions();
      positions[positions.length - 1].id = `SR${opened}`;
      trader.savePositions(positions);
    }

    if (resolved.managePosition) {
      for (const { book, index, bar } of due) {
        for (const position of openOn(book.symbol)) {
          if (position.meta.executionMode !== "native") continue;
          const update = resolved.managePosition({ bars: book.bars, index, position, options: opts, interval });
          if (update && update.closeAtMarket) {
            await trader.closePosition(position.id, { reason: update.closeReason || "TIME_STOP", exitPrice: bar.close, at });
          } else if (update) {
            trader.replaceExitLevels(position.id, { stopLoss: update.stopLoss, target: update.target });
          }
        }
      }
    }

    const open = trader.getOpenPositions();
    trader.savePositions(open);
    const { equity, totalRiskPct } = trader.getRiskState({ at });
    equityCurve.push({ at, equity, openPositions: open.length, openRiskPct: totalRiskPct });
  }

  const stats = trader.readStats({ at: timeline[timeline.length - 1] });
  const start = { equity: stats.startingBalance };
  return {
    strategy: definition.id,
    interval,
    costScenario,
    entrySeed,
    markets: books.map((b) => b.symbol),
    excluded,
    from: timeline[0],
    to: timeline[timeline.length - 1],
    limits: {
      riskPerTradePct: runConfig.maxRiskPerTrade * 100,
      totalRiskPct: runConfig.maxTotalRisk * 100,
      maxOpenPositions: runConfig.maxOpenPositions,
    },
    signals,
    opened,
    refusals,
    refused,
    // First entry refused by the realized-drawdown limit. That limit never
    // resets, so the account opens nothing after this.
    haltedAt,
    stats,
    netReturnPct: stats.pnlPct,
    // Marked at every close across all open positions together, from the
    // starting balance. This is the account's drawdown, not one market's.
    maxDrawdownPct: maxDrawdownPct([start, ...equityCurve]),
    peakOpenPositions: equityCurve.reduce((most, p) => Math.max(most, p.openPositions), 0),
    trades: trader.getHistory(),
    openAtEnd: trader.getOpenPositions(),
    equityCurve,
    caveats: costCaveats(costSummary(runConfig)),
  };
}

module.exports = { runSharedReplay, seededRandom, shuffled };
