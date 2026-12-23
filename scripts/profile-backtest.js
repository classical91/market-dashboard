"use strict";

// Replay a set of strategies over Binance's public candle archive, across many
// markets and timeframes, on the same contract the live demo accounts run
// (executionMode "demo", baseline fees and slippage).
//
//   node scripts/profile-backtest.js [--profile trial-2] [--timeframes 1h,4h,1D]
//        [--from 2024-01] [--split 2025-07-01] [--cache DIR] [--json FILE]
//
// Every market gets its own $10,000 ledger, and results are pooled in R (profit
// divided by the amount risked) so a quiet market counts the same as a wild
// one. --split separates the period used for choosing from the period that was
// left alone; only the second one is evidence.

const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { execFileSync } = require("node:child_process");
const { Worker, isMainThread, parentPort, workerData } = require("node:worker_threads");

const ARCHIVE = "https://s3-ap-northeast-1.amazonaws.com/data.binance.vision/data/spot/monthly/klines";
const ARCHIVE_INTERVAL = { "1D": "1d" };

function arg(name, fallback) {
  const at = process.argv.indexOf(`--${name}`);
  return at === -1 ? fallback : process.argv[at + 1];
}

function monthsFrom(start) {
  const out = [];
  const now = new Date();
  const cursor = new Date(`${start}-01T00:00:00Z`);
  while (cursor < new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))) {
    out.push(cursor.toISOString().slice(0, 7));
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  return out;
}

async function loadCandles(symbol, timeframe, months, cache) {
  const interval = ARCHIVE_INTERVAL[timeframe] || timeframe;
  const bars = [];
  for (const month of months) {
    const name = `${symbol}-${interval}-${month}.zip`;
    const file = path.join(cache, name);
    if (!fs.existsSync(file)) {
      const res = await fetch(`${ARCHIVE}/${symbol}/${interval}/${name}`);
      if (res.status === 404) continue; // Not listed yet that month.
      if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
      fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
    }
    for (const line of execFileSync("unzip", ["-p", file], { encoding: "utf8", maxBuffer: 1 << 28 }).split("\n")) {
      const c = line.split(",");
      if (!/^\d+$/.test(c[0])) continue;
      // The archive switched from milliseconds to microseconds in 2025.
      const ms = (value) => (value.length > 13 ? Math.floor(Number(value) / 1000) : Number(value));
      bars.push({ openTime: ms(c[0]), open: +c[1], high: +c[2], low: +c[3], close: +c[4], volume: +c[5], closeTime: ms(c[6]),
        quoteVolume: c[7] ? +c[7] : null, takerBuyQuote: c[10] ? +c[10] : null });
    }
  }
  return bars.sort((a, b) => a.openTime - b.openTime);
}

function trimmedMean(rs) {
  const kept = [...rs].sort((a, b) => b - a).slice(Math.ceil(rs.length / 100));
  return kept.length ? kept.reduce((a, b) => a + b, 0) / kept.length : 0;
}

function summarize(rs) {
  const wins = rs.filter((r) => r > 0);
  const gross = wins.reduce((a, b) => a + b, 0);
  const lost = -rs.filter((r) => r <= 0).reduce((a, b) => a + b, 0);
  const mean = rs.length ? (gross - lost) / rs.length : 0;
  const sd = Math.sqrt(rs.reduce((a, r) => a + (r - mean) ** 2, 0) / Math.max(1, rs.length - 1));
  return {
    trades: rs.length,
    winRate: rs.length ? (wins.length / rs.length) * 100 : 0,
    expectancyR: mean,
    profitFactor: lost > 0 ? gross / lost : null,
    // How many standard errors the average is from zero. Trades across
    // correlated coins are not independent, so this flatters the result.
    t: sd > 0 ? mean / (sd / Math.sqrt(rs.length)) : 0,
    // The average with the best 1% of trades removed. A result that turns
    // negative here rests on a handful of outliers.
    trimmedR: trimmedMean(rs),
  };
}

async function work() {
  const { BacktestService } = require("../src/services/trading/backtest");
  const { makeTradingConfig } = require("../src/services/trading/config");
  const { jobs, months, cache, options, costs } = workerData;
  const service = new BacktestService({ config: makeTradingConfig() });
  for (const { symbol, timeframe, strategies } of jobs) {
    const candles = await loadCandles(symbol, timeframe, months, cache);
    for (const strategy of strategies) {
      let trades = [];
      let error = null;
      try {
        const run = await service.run({ symbol, interval: timeframe, candles, strategy, options, executionMode: "demo", costScenario: costs });
        trades = run.trades.map((t) => ({ at: Date.parse(t.openedAt), r: t.rMultiple, long: t.direction === "LONG" }));
      } catch (err) {
        error = err.message;
      }
      parentPort.postMessage({ symbol, timeframe, strategy, trades, error });
    }
  }
}

async function main() {
  const { DEFAULT_DEMO_SYMBOLS } = require("../src/services/trading/live-research-runner");
  const { getProfile } = require("../src/services/trading/profiles");
  const strategies = arg("strategies") ? arg("strategies").split(",") : getProfile(arg("profile", "trial-2")).strategyIds;
  const timeframes = arg("timeframes", "1h,4h,1D").split(",");
  const symbols = arg("symbols") ? arg("symbols").split(",") : DEFAULT_DEMO_SYMBOLS;
  const cache = path.resolve(arg("cache", path.join(os.tmpdir(), "binance-archive")));
  const split = Date.parse(arg("split", "2025-07-01"));
  fs.mkdirSync(cache, { recursive: true });

  const jobs = timeframes.flatMap((timeframe) => symbols.map((symbol) => ({ symbol, timeframe, strategies })));
  const threads = Math.min(jobs.length, os.cpus().length);
  const rows = [];
  await Promise.all(Array.from({ length: threads }, (_, n) => new Promise((resolve, reject) => {
    new Worker(__filename, {
      workerData: {
        jobs: jobs.filter((_, i) => i % threads === n),
        months: monthsFrom(arg("from", "2024-01")),
        cache,
        costs: arg("costs", "baseline"),
        options: JSON.parse(arg("options", "{}")),
      },
    }).on("message", (row) => rows.push(row)).on("error", reject).on("exit", resolve);
  })));

  const report = [];
  for (const strategy of strategies) {
    for (const timeframe of timeframes) {
      const mine = rows.filter((r) => r.strategy === strategy && r.timeframe === timeframe);
      for (const row of mine) if (row.error) console.error(`${strategy} ${row.symbol} ${timeframe}: ${row.error}`);
      const trades = mine.flatMap((r) => r.trades);
      const rs = (keep) => trades.filter(keep).map((t) => t.r);
      report.push({
        strategy,
        timeframe,
        chosenOn: summarize(rs((t) => t.at < split)),
        unseen: summarize(rs((t) => t.at >= split)),
        unseenLong: summarize(rs((t) => t.at >= split && t.long)),
        unseenShort: summarize(rs((t) => t.at >= split && !t.long)),
      });
    }
  }
  const cell = (s) => `${String(s.trades).padStart(6)} ${s.winRate.toFixed(1).padStart(5)}% ${s.expectancyR.toFixed(3).padStart(7)}R pf ${(s.profitFactor ?? 0).toFixed(2)} t ${s.t.toFixed(1).padStart(5)} trim ${s.trimmedR.toFixed(3).padStart(6)}`;
  console.log(`${"strategy".padEnd(22)}${"tf".padEnd(5)}${"before split".padEnd(56)}| after split`);
  for (const r of report) console.log(`${r.strategy.padEnd(22)}${r.timeframe.padEnd(5)}${cell(r.chosenOn)} | ${cell(r.unseen)}`);
  if (arg("json")) fs.writeFileSync(arg("json"), JSON.stringify(report, null, 2));
}

module.exports = { loadCandles, summarize };

if (require.main === module) (isMainThread ? main() : work()).catch((err) => {
  console.error(err);
  process.exit(1);
});
