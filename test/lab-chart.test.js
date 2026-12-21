"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { candle, flow, fills, liquidations } = require("../public/assets/js/lab-chart");
const { BacktestService } = require("../src/services/trading/backtest");
const { makeTradingConfig } = require("../src/services/trading/config");
const { SignalScreenerService } = require("../src/services/signal-screener");

const rows = Array.from({ length: 140 }, (_, i) => [
  i * 60000, "10", "12", "9", "11", "9", (i + 1) * 60000 - 1, "100", 20, "4", "45",
]);
const bars = rows.map(candle);
const at = i => new Date(bars[i].closeTime).toISOString();

test("Binance quote volume is split by aggressor and summed from the previous closed bar", () => {
  assert.deepEqual(flow(bars[0], 0), { buy: 45, sell: 55, cvd: -10 });
  assert.deepEqual(flow({ ...bars[1], takerBuyQuote: 80 }, -10), { buy: 80, sell: 20, cvd: 50 });
  assert.deepEqual(flow({ ...bars[1], takerBuyQuote: null }, 0), {});
  assert.deepEqual(flow({ ...bars[1], takerBuyQuote: 101 }, 0), {});
});

test("chart requests return replay candles, preserve the ledger and exclude invalid bars", async t => {
  t.mock.method(global, "fetch", async () => ({ ok: true, json: async () => rows }));
  const source = new SignalScreenerService();
  const candles = await source._fetchKlines("BTCUSDT", "1m");
  assert.equal(candles[0].quoteVolume, 100);
  assert.equal(candles[0].takerBuyQuote, 45);
  candles.push({ high: NaN, close: 10, low: 9 });
  const service = new BacktestService({ config: makeTradingConfig(), signalScreenerService: { getCandles: async () => candles } });
  const input = { symbol: "BTCUSDT", interval: "1m" };
  const plain = await service.backtestSymbol(input);
  const chart = await service.backtestSymbol({ ...input, includeChart: true });
  assert.equal(plain.chartBars, undefined);
  assert.deepEqual(chart.chartBars, bars);
  assert.equal(chart.bars, chart.chartBars.length);
  assert.deepEqual(chart.trades, plain.trades);
  assert.deepEqual(chart.stats, plain.stats);
});

test("fills map candle close timestamps to bar starts including partial exits and still-open trades", () => {
  const markers = fills(bars, [
    { direction: "SHORT", openedAt: at(5), exits: [] },
    { direction: "LONG", openedAt: at(1), exits: [{ at: at(2) }, { at: at(4) }] },
    { direction: "LONG", openedAt: "invalid" },
  ]);
  assert.deepEqual(markers.map(m => [m.time, m.shape]), [[60, "arrowUp"], [120, "square"], [240, "square"], [300, "arrowDown"]]);
});

test("aggr points use the requested futures market and exact UTC bar, excluding missing totals", () => {
  const market = "BINANCE_FUTURES:btcusdt";
  const payload = { format: "point", columns: { time: 0, market: 1, lbuy: 2, lsell: 3 },
    results: [[60, market, 20, 50], [120, market, null, null], [180, "BINANCE:btcusdt", 12, 0], [61, market, 99, 0]] };
  const events = liquidations(payload, market, bars);
  assert.deepEqual(events.map(e => [e.time, e.value, e.position]), [[60, 70, "belowBar"]]);
  assert.throws(() => liquidations({}, market, bars));
});
