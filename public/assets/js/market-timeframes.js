// Shared by the replay engine and both browser charts. All timestamps are UTC ms.
(function () {
  "use strict";
  const day = 86400000;
  const sources = { "2m": "1m", "10m": "5m", "3M": "1M" };
  function binance(interval) {
    return sources[interval] || (interval === "1M" ? interval : interval.toLowerCase());
  }
  function bounds(time, interval) {
    if (interval === "1M" || interval === "3M") {
      const date = new Date(time);
      const count = interval === "3M" ? 3 : 1;
      const month = Math.floor(date.getUTCMonth() / count) * count;
      return [Date.UTC(date.getUTCFullYear(), month, 1), Date.UTC(date.getUTCFullYear(), month + count, 1)];
    }
    const units = { s: 1000, m: 60000, h: 3600000, D: day, W: 7 * day };
    const width = parseInt(interval, 10) * units[interval.slice(-1)];
    // Weeks open Monday. Align three-day groups with the Binance 3d grid.
    const anchor = interval === "1W" ? 4 * day : interval === "3D" ? day : 0;
    const open = Math.floor((time - anchor) / width) * width + anchor;
    return [open, open + width];
  }

  // Skip truncated leading groups and historic groups with missing source bars.
  // The final group can still be forming. Never add repeated WebSocket updates.
  function aggregate(rows, interval) {
    if (!sources[interval]) return rows;
    const result = [];
    let bar, next;
    for (const r of rows) {
      const [start, end] = bounds(r.openTime, interval);
      if (start === r.openTime) {
        bar = { ...r, closeTime: end - 1 };
      } else if (bar && r.openTime === next && start === bar.openTime) {
        bar.high = Math.max(bar.high, r.high);
        bar.low = Math.min(bar.low, r.low);
        bar.close = r.close;
        for (const key of ["volume", "quoteVolume", "takerBuyQuote"]) if (key in bar) bar[key] += r[key];
      } else {
        bar = null;
      }
      next = r.closeTime + 1;
      if (bar && (next === end || r === rows.at(-1))) result.push(bar);
    }
    return result.slice(-500);
  }
  const api = { binance, bounds, aggregate };
  if (typeof module !== "undefined") module.exports = api;
  else window.MarketTimeframes = api;
})();
