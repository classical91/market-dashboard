"use strict";

const { MemoryCache } = require("../cache");
const { bounds } = require("../../../public/assets/js/market-timeframes");

const intervals = new Map(Object.entries({
  "1m": "1min", "2m": "1min", "3m": "3min", "5m": "5min", "10m": "5min",
  "15m": "15min", "30m": "30min", "1h": "1hour", "2h": "2hour", "4h": "4hour",
  "6h": "6hour", "8h": "8hour", "12h": "12hour", "1D": "1day", "3D": "1day",
  "1W": "1day", "1M": "1month", "3M": "1month",
}));

// Both UTA markets use seconds and O/H/L/C. Never infer taker sides from OHLC.
function groupHistory(rows, interval) {
  const bars = new Map();
  for (const row of rows.slice().sort((a, b) => a[0] - b[0])) {
    const [ts, open, high, low, close] = row.slice(0, 5).map(Number);
    if (![ts, open, high, low, close].every(n => Number.isFinite(n) && n > 0)) continue;
    const time = bounds(ts * 1000, interval)[0] / 1000;
    const bar = bars.get(time);
    if (!bar) bars.set(time, { time, open, high, low, close });
    else {
      bar.high = Math.max(high, bar.high);
      bar.low = Math.min(low, bar.low);
      bar.close = close;
    }
  }
  return [...bars.values()].slice(-1000);
}

function createHistory(registry) {
  const cache = new MemoryCache();
  return async function history(market, asset, interval) {
    const source = intervals.get(interval);
    if (!source) throw Object.assign(new Error("Unsupported chart interval"), { statusCode: 400 });
    const { symbol } = await registry.get(market, asset);
    const tradeType = market.toUpperCase();
    const params = new URLSearchParams({ tradeType, symbol, interval: source });
    const rows = await cache.getOrLoad(params.toString(), 15000, async () => {
      const res = await registry.fetchImpl(registry.baseUrl + "/api/ua/v2/market/kline?" + params,
        { signal: AbortSignal.timeout(6000), headers: { accept: "application/json" } });
      if (!res.ok) throw new Error("KuCoin candles unavailable");
      const { code, data } = await res.json();
      if (code !== "200000" || data?.symbol !== symbol || data.tradeType !== tradeType || !Array.isArray(data.list)) {
        throw new Error("Invalid KuCoin candle response");
      }
      return data.list;
    });
    return groupHistory(rows, interval);
  };
}
module.exports = { createHistory, groupHistory };
