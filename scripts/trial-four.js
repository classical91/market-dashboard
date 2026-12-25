"use strict";

// node scripts/trial-four.js [archive-cache] > trial-four-results.json
const { loadCandles, summarize } = require("./profile-backtest");
const { DEFAULT_DEMO_SYMBOLS } = require("../src/services/trading/live-research-runner");
const { BacktestService } = require("../src/services/trading/backtest");
const { makeTradingConfig } = require("../src/services/trading/config");
const { getProfile } = require("../src/services/trading/profiles");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const { mkdirSync } = require("node:fs");

const profile = getProfile(require.main === module && process.argv[3] || "trial-4");
const config = makeTradingConfig({ accountSize: 10000, maxRiskPerTrade: 0.005, dailyLossLimitPct: 2 });
const service = new BacktestService({ config: { ...config, realizedDrawdownLimitPct: 10 } });
const steps = { "15m": 900000, "1h": 3600000, "4h": 14400000 };
const windows = [2, 5, 8, 11];

// The four fixed 500-candle windows, one entry per window. Exported so the
// shared-account replay runs on exactly the candles these trials were judged on.
async function loadWindows(interval, cache) {
  const samples = [];
  for (const month of windows) {
    const end = Date.UTC(2026, month, 1);
    const months = Array.from({ length: interval === "4h" ? 3 : 1 }, (_, i) =>
      new Date(Date.UTC(2026, month - 1 - i, 1)).toISOString().slice(0, 7));
    const sample = [];
    for (const symbol of DEFAULT_DEMO_SYMBOLS) {
      // Binance repeats an identical AVAX 4h row in May. Only discard
      // exact duplicates. A conflicting row or gap fails the time check.
      const raw = await loadCandles(symbol, interval, months, cache);
      const candles = raw.filter((b, i) => i === 0 || b.openTime !== raw[i - 1].openTime ||
        JSON.stringify(b) !== JSON.stringify(raw[i - 1])).slice(-500);
      if (candles.length !== 500 || candles.some((b, i) => b.closeTime !== end - (499 - i) * steps[interval] - 1)) {
        throw new Error("Incomplete window " + [symbol, interval, month].join(" "));
      }
      sample.push({ symbol, candles });
    }
    samples.push(sample);
  }
  return samples;
}

async function main() {
  const cache = process.argv[2] || join(tmpdir(), "binance-archive");
  mkdirSync(cache, { recursive: true });
  const report = [];
  for (const interval of Object.keys(steps)) {
    const samples = await loadWindows(interval, cache);
    for (const strategy of [...(profile.controls || []), ...profile.strategyIds]) {
      async function replay(sample, costScenario) {
        const returns = [];
        let worstDrawdown = 0;
        for (const { symbol, candles } of sample) {
          const run = await service.run({ symbol, candles, interval, strategy, warmupBars: 320, executionMode: "demo", costScenario });
          let peak = 10000;
          for (const point of run.equityCurve) {
            peak = Math.max(peak, point.equity);
            worstDrawdown = Math.max(worstDrawdown, 100 * (1 - point.equity / peak));
          }
          returns.push(...run.trades.map(t => t.rMultiple));
        }
        returns.drawdown = worstDrawdown;
        return returns;
      }
      const folds = [];
      for (const sample of samples) folds.push(await replay(sample, "baseline"));
      const development = summarize(folds[0].concat(folds[1]));
      const validation = summarize(folds[2].concat(folds[3]));
      const stress = summarize((await replay(samples[2], "stress")).concat(await replay(samples[3], "stress")));
      // Freeze the eligible set before August, then expand training through
      // August for the November decision. Keep all diagnostic rows visible.
      const selected = [development, summarize(folds.slice(0, 3).flat())].map(r => r.expectancyR > 0);
      const drawdown = Math.max(...folds.map(f => f.drawdown));
      const qualified = (profile.id !== "trial-5" || drawdown < 10) && selected.every(Boolean) && validation.trades >= 30 &&
        folds.slice(2).every(f => summarize(f).expectancyR > 0) && stress.expectancyR > 0;
      const row = { strategy, interval, folds: folds.map(summarize), development, validation, stress, selected, qualified, drawdown };
      report.push(row);
      console.error(interval, strategy, development.expectancyR.toFixed(3), validation.trades,
        validation.expectancyR.toFixed(3), stress.expectancyR.toFixed(3), qualified);
    }
  }
  console.log(JSON.stringify(compact(report), null, 2));
}
function compact(report) {
  const output = {};
  const average = r => r.trades ? Number(r.expectancyR.toFixed(3)) : null;
  for (const row of report) {
    const group = output[row.strategy] ||= {};
    group[row.interval] = {
      trades: row.validation.trades, average: average(row.validation), stress: average(row.stress),
      development: average(row.development), august: average(row.folds[2]), november: average(row.folds[3]),
      ...(profile.id === "trial-5" ? { drawdown: Number(row.drawdown.toFixed(2)) } : {}),
      qualified: row.qualified,
    };
  }
  return output;
}

module.exports = { compact, loadWindows };
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
