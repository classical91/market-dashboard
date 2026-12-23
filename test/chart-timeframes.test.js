"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { bounds, aggregate, binance } = require("../public/assets/js/market-timeframes");
const { mergeBars } = require("../public/assets/js/kucoin-chart");
const { groupHistory, createHistory } = require("../src/services/kucoin-live-trades/history");
const { MemoryCache } = require("../src/services/cache");
const { SignalScreenerService, INTERVAL_MAP } = require("../src/services/signal-screener");
const { query } = require("../public/assets/js/aggr-flow");

const frames = ["2m", "5m", "10m", "15m", "30m", "1h", "4h", "8h", "12h", "1D", "3D", "1W", "1M", "3M"];
const day = 86400000;
const bar = (openTime, step, price) => ({ openTime, closeTime: openTime + step - 1,
  open: price, high: price + 1, low: price - 1, close: price, volume: 5, quoteVolume: 30, takerBuyQuote: 12 });

test("both pickers offer each requested timeframe and both providers map them", async () => {
  const history = createHistory({
    get: async () => ({ symbol: "BTC-USDT" }),
    fetchImpl: async url => {
      assert.doesNotMatch(url, /undefined/);
      return { ok: true, json: async () => ({ code: "200000", data: { symbol: "BTC-USDT", tradeType: "SPOT", list: [] } }) };
    },
    baseUrl: "https://api.kucoin.com",
  });
  for (const [page, id] of [["assets/js/lab-chart.js", "tl-bt-interval"], ["kucoin-live-trades.html", "klt-interval"]]) {
    const select = readFileSync(require.resolve("../public/" + page), "utf8").split('id="' + id + '"')[1].split("</select>")[0];
    for (const frame of frames) {
      assert.ok(select.includes('value="' + frame + '"'), frame);
      assert.equal(INTERVAL_MAP[frame], binance(frame));
      await history("spot", "BTC", frame);
    }
  }
  await assert.rejects(history("spot", "BTC", "other"), /Unsupported/);
});

test("two and ten minute groups exclude leading fragments and keep exact order flow", () => {
  for (const [tf, step] of [["2m", 60000], ["10m", 300000]]) {
    const rows = [1, 2, 3, 4].map(i => bar(i * step, step, 10 + i));
    const result = aggregate(rows, tf);
    assert.deepEqual(result[0], { openTime: 2 * step, closeTime: 4 * step - 1,
      open: 12, high: 14, low: 11, close: 13, volume: 10, quoteVolume: 60, takerBuyQuote: 24 });
    assert.equal(result[1].closeTime, 6 * step - 1);
    assert.equal(rows[1].volume, 5);
    assert.equal(aggregate([rows[1], rows[3]], tf).length, 1);
  }
});

test("UTC weeks, leap months and quarters have calendar boundaries", () => {
  const feb = Date.UTC(2024, 1, 29);
  assert.deepEqual(bounds(feb, "1W"), [Date.UTC(2024, 1, 26), Date.UTC(2024, 2, 4)]);
  assert.deepEqual(bounds(feb, "1M"), [Date.UTC(2024, 1, 1), Date.UTC(2024, 2, 1)]);
  assert.deepEqual(bounds(feb, "3M"), [Date.UTC(2024, 0, 1), Date.UTC(2024, 3, 1)]);
  assert.equal(bounds(1797897600000, "3D")[0], 1797897600000);
  assert.equal(binance("1M"), "1M");
  const rows = [0, 1, 2, 3].map(i => bar(Date.UTC(2024, i, 1), [31, 29, 31, 30][i] * day, 100 + i));
  const quarters = aggregate(rows, "3M");
  assert.equal(quarters[0].closeTime, Date.UTC(2024, 3, 1) - 1);
  assert.equal(quarters[0].volume, 15);
  const req = query({ symbol: "BTCUSDT", interval: "3M", bars: 100, trades: [{ openedAt: new Date(quarters[0].closeTime).toISOString() }] });
  assert.equal(req.entries[0].start, Date.UTC(2024, 0, 1));
  assert.equal(req.step, day);
});

test("native and grouped replay caches remain independent", async () => {
  const service = new SignalScreenerService({ cache: new MemoryCache() });
  const calls = [];
  service._fetchKlines = async (_, src, tf) => { calls.push(src); return [tf]; };
  for (const interval of ["1m", "2m", "1M", "3M", "2m"]) {
    assert.deepEqual(await service.getCandles("BTCUSDT", interval), [interval]);
  }
  assert.deepEqual(calls, ["1m", "1m", "1M", "1M"]);
});

test("KuCoin descending history joins observed minute data without inventing historic volume", () => {
  const history = groupHistory([[180, 4, 7, 3, 5], [120, 5, 6, 4, 4], [60, 2, 3, 1, 3]], "2m");
  const bars = mergeBars(history, [{ t: 180000, open: 4, high: 8, low: 4, close: 7, buyNotional: 9, sellNotional: 2 }], "2m");
  assert.equal(bars[0].buy, undefined);
  assert.deepEqual(bars[1], { time: 120, open: 5, high: 8, low: 3, close: 7, buy: 9, sell: 2 });
  assert.equal(history[1].close, 5);
});
