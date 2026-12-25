"use strict";

// Replay a strategy the way its demo account trades it: every market sharing one
// balance and one risk budget. Prints that beside the usual one-account-per-
// market figures, so the difference is visible.
//
//   node scripts/shared-replay.js [--strategies trial5_don_retest,...]
//        [--timeframe 4h] [--from 2025-07 [--to 2026-11]] [--orders 20]
//        [--costs baseline] [--symbols BTCUSDT,...] [--cache DIR] [--json FILE]
//
// Without --from it uses the four 500-candle windows Trials 4 and 5 were judged
// on, each starting from a fresh account. With --from it is one continuous
// account over the whole period.
//
// --orders replays that many random entry orders. When more markets signal at
// once than the account can hold, which ones it takes is arbitrary, so the
// spread across orders is part of the result.

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Worker, isMainThread, parentPort, workerData } = require("node:worker_threads");
const { loadCandles, summarize } = require("./profile-backtest");

function arg(name, fallback) {
  const at = process.argv.indexOf(`--${name}`);
  return at === -1 ? fallback : process.argv[at + 1];
}

function monthRange(from, to) {
  const out = [];
  const cursor = new Date(`${from}-01T00:00:00Z`);
  const end = new Date(`${to}-01T00:00:00Z`);
  for (; cursor <= end; cursor.setUTCMonth(cursor.getUTCMonth() + 1)) out.push(cursor.toISOString().slice(0, 7));
  return out;
}

function lastFullMonth() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).toISOString().slice(0, 7);
}

async function loadPeriods({ timeframe, from, to, symbols, cache }) {
  if (!from) {
    const { loadWindows } = require("./trial-four");
    const windows = await loadWindows(timeframe, cache);
    return ["Feb", "May", "Aug", "Nov"].map((label, i) => ({
      label, markets: windows[i].filter((m) => !symbols || symbols.includes(m.symbol)),
    }));
  }
  const { DEFAULT_DEMO_SYMBOLS } = require("../src/services/trading/live-research-runner");
  const markets = [];
  for (const symbol of symbols || DEFAULT_DEMO_SYMBOLS) {
    const raw = await loadCandles(symbol, timeframe, monthRange(from, to), cache);
    // The archive repeats a few identical rows. Drop only exact repeats: two
    // different candles for one close make the replay fail instead of guessing.
    markets.push({ symbol, candles: raw.filter((b, i) => i === 0 || JSON.stringify(b) !== JSON.stringify(raw[i - 1])) });
  }
  return [{ label: `${from}..${to}`, markets }];
}

// Same strategy, same limits, but a fresh account for every market.
async function isolated({ markets, strategy, timeframe, costs, warmupBars, config }) {
  const { BacktestService } = require("../src/services/trading/backtest");
  const service = new BacktestService({ config });
  const trades = [];
  let worst = 0;
  for (const { symbol, candles } of markets) {
    let run;
    try {
      run = await service.run({ symbol, candles, interval: timeframe, strategy, warmupBars, executionMode: "demo", costScenario: costs });
    } catch (err) {
      if (/Not enough candles/.test(err.message)) continue; // The shared replay lists it as excluded.
      throw err;
    }
    trades.push(...run.trades);
    let peak = run.stats.startingBalance;
    for (const { equity } of run.equityCurve) {
      peak = Math.max(peak, equity);
      worst = Math.max(worst, 100 * (1 - equity / peak));
    }
  }
  return { trades, worstMarketDrawdownPct: worst };
}

async function work() {
  const { runSharedReplay } = require("../src/services/trading/shared-replay");
  const { makeTradingConfig } = require("../src/services/trading/config");
  const { timeframe, costs, jobs, load } = workerData;
  const periods = await loadPeriods(load);
  // 320 is the warmup Trials 4 and 5 used.
  const base = { interval: timeframe, warmupBars: 320, config: makeTradingConfig() };
  for (const { strategy, period, seed } of jobs) {
    const { label, markets } = periods[period];
    if (seed === "isolated") {
      const { trades, worstMarketDrawdownPct } = await isolated({ ...base, markets, strategy, timeframe, costs });
      parentPort.postMessage({ strategy, period, label, seed, worstMarketDrawdownPct,
        trades: trades.map((t) => ({ key: `${t.symbol}|${t.openedAt}`, r: t.rMultiple })) });
    } else {
      const run = await runSharedReplay({ ...base, markets, strategy, costScenario: costs, entrySeed: seed });
      parentPort.postMessage({ strategy, period, label, seed,
        netReturnPct: run.netReturnPct, maxDrawdownPct: run.maxDrawdownPct, peakOpenPositions: run.peakOpenPositions,
        signals: run.signals, refusals: run.refusals, openAtEnd: run.openAtEnd.length,
        haltedAt: run.haltedAt && new Date(run.haltedAt).toISOString(), limits: run.limits,
        excluded: run.excluded, caveats: run.caveats,
        trades: run.trades.map((t) => ({ key: `${t.symbol}|${t.openedAt}`, r: t.rMultiple })) });
    }
  }
}

function spread(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length / 2;
  return {
    low: sorted[0],
    median: sorted.length % 2 ? sorted[Math.floor(mid)] : (sorted[mid - 1] + sorted[mid]) / 2,
    high: sorted[sorted.length - 1],
  };
}

function buildReport(rows) {
  const report = [];
  for (const alone of rows.filter((r) => r.seed === "isolated")) {
    const shared = rows.filter((r) => r.strategy === alone.strategy && r.period === alone.period && r.seed !== "isolated");
    const expectancy = (r) => summarize(r.trades.map((t) => t.r)).expectancyR;
    // Trades the separate accounts took that the one account never did.
    const missed = shared.flatMap((run) => {
      const taken = new Set(run.trades.map((t) => t.key));
      return alone.trades.filter((t) => !taken.has(t.key)).map((t) => t.r);
    });
    const refusals = {};
    for (const run of shared) {
      for (const [code, n] of Object.entries(run.refusals)) refusals[code] = (refusals[code] || 0) + n / shared.length;
    }
    report.push({
      strategy: alone.strategy,
      period: alone.label,
      separateAccounts: {
        trades: alone.trades.length, expectancyR: expectancy(alone), worstMarketDrawdownPct: alone.worstMarketDrawdownPct,
      },
      sharedAccount: {
        orders: shared.length,
        trades: spread(shared.map((r) => r.trades.length)),
        expectancyR: spread(shared.map(expectancy)),
        netReturnPct: spread(shared.map((r) => r.netReturnPct)),
        maxDrawdownPct: spread(shared.map((r) => r.maxDrawdownPct)),
        profitableOrders: shared.filter((r) => r.netReturnPct > 0).length,
        haltedOrders: shared.filter((r) => r.haltedAt).length,
        peakOpenPositions: Math.max(...shared.map((r) => r.peakOpenPositions)),
        meanRefusals: Object.fromEntries(Object.entries(refusals).map(([k, v]) => [k, Number(v.toFixed(1))])),
        meanMissedTrades: Number((missed.length / shared.length).toFixed(1)),
        missedExpectancyR: missed.length ? summarize(missed).expectancyR : null,
        limits: shared[0].limits,
      },
      excluded: shared[0].excluded,
      caveats: shared[0].caveats,
    });
  }
  return report;
}

async function main() {
  const strategies = arg("strategies", "trial5_don_retest").split(",");
  const timeframe = arg("timeframe", "4h");
  const orders = Math.max(1, Math.trunc(Number(arg("orders", "20"))) || 1);
  const from = arg("from", null);
  const cache = path.resolve(arg("cache", path.join(os.tmpdir(), "binance-archive")));
  fs.mkdirSync(cache, { recursive: true });
  const load = { timeframe, from, to: arg("to", lastFullMonth()), symbols: arg("symbols") ? arg("symbols").split(",") : null, cache };
  // Fill the cache once here so the workers only read it.
  const periods = await loadPeriods(load);

  const seeds = ["isolated", ...Array.from({ length: orders }, (_, i) => i + 1)];
  const jobs = strategies.flatMap((strategy) => periods.flatMap((_, period) => seeds.map((seed) => ({ strategy, period, seed }))));
  const threads = Math.min(jobs.length, os.cpus().length);
  const rows = [];
  await Promise.all(Array.from({ length: threads }, (_, n) => new Promise((resolve, reject) => {
    new Worker(__filename, { workerData: { load, timeframe, costs: arg("costs", "baseline"), jobs: jobs.filter((_, i) => i % threads === n) } })
      .on("message", (row) => rows.push(row)).on("error", reject).on("exit", resolve);
  })));
  rows.sort((a, b) => strategies.indexOf(a.strategy) - strategies.indexOf(b.strategy) || a.period - b.period || (a.seed > b.seed ? 1 : -1));

  const report = buildReport(rows);
  const range = (s, digits) => `${s.median.toFixed(digits)} (${s.low.toFixed(digits)} to ${s.high.toFixed(digits)})`;
  for (const { strategy, period, separateAccounts: a, sharedAccount: b, excluded } of report) {
    console.log(`\n${strategy} ${timeframe} ${period}`);
    console.log(`  separate accounts  ${a.trades} trades, ${a.expectancyR.toFixed(3)}R average, worst single market drawdown ${a.worstMarketDrawdownPct.toFixed(2)}%`);
    console.log(`  one account        median (range) over ${b.orders} entry orders, up to ${b.peakOpenPositions} of ${b.limits.maxOpenPositions} positions open`);
    console.log(`    trades           ${range(b.trades, 0)}`);
    console.log(`    average R        ${range(b.expectancyR, 3)}`);
    console.log(`    return %         ${range(b.netReturnPct, 2)}, profitable in ${b.profitableOrders} of ${b.orders}`);
    console.log(`    drawdown %       ${range(b.maxDrawdownPct, 2)}${b.haltedOrders ? `, halted by the drawdown limit in ${b.haltedOrders}` : ""}`);
    console.log(`    refused signals  ${JSON.stringify(b.meanRefusals)}`);
    console.log(`    missed trades    ${b.meanMissedTrades}, which averaged ${b.missedExpectancyR === null ? "n/a" : `${b.missedExpectancyR.toFixed(3)}R`} in separate accounts`);
    for (const one of excluded) console.log(`    excluded         ${one.symbol}: ${one.reason}`);
  }
  if (report.length) console.log(`\n${report[0].caveats.join("\n")}`);
  if (arg("json")) fs.writeFileSync(arg("json"), JSON.stringify(report, null, 2));
}

module.exports = { buildReport, spread, monthRange };

if (require.main === module || !isMainThread) (isMainThread ? main() : work()).catch((err) => {
  console.error(err);
  process.exit(1);
});
