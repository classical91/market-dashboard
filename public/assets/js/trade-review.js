// Trade details always come from the ledger. Candles provide the time axis only.
(function () {
  "use strict";
  function executions(trade) {
    const exits = (trade.exits || []).slice();
    if (!exits.length && trade.closedAt && Number.isFinite(trade.exitPrice)) {
      exits.push({ at: trade.closedAt, price: trade.exitPrice, reason: trade.closeReason });
    }
    return [{ at: trade.openedAt, price: trade.entryPrice, size: trade.initialSize, label: "Entry" },
      ...exits.map((exit, i) => ({
        ...exit, label: trade.closedAt && i === exits.length - 1 ? "Exit" : "Partial exit",
      }))];
  }

  function barIndex(bars, at) {
    const time = Date.parse(at);
    if (!Number.isFinite(time)) return -1;
    let left = 0, right = bars.length - 1;
    while (left <= right) {
      const i = Math.floor((left + right) / 2);
      if (time < bars[i].openTime) right = i - 1;
      else if (time > bars[i].closeTime) left = i + 1;
      else return i;
    }
    return -1;
  }

  // Use the recorded timeframe when possible. Widen long trades to keep both
  // sides and surrounding candles inside Binance's 1,000-candle response.
  function paperWindow(trade, now = Date.now()) {
    const start = Date.parse(trade.openedAt);
    const end = trade.closedAt ? Date.parse(trade.closedAt) : now;
    if (!Number.isFinite(start + end) || end < start) return null;
    const steps = { "1m": 1, "3m": 3, "5m": 5, "15m": 15, "30m": 30, "1h": 60,
      "2h": 120, "4h": 240, "6h": 360, "8h": 480, "12h": 720, "1D": 1440, "1W": 10080 };
    const requested = trade.meta?.timeframe || trade.timeframe || "1h";
    const min = steps[requested] || 60;
    const tf = Object.keys(steps).find(k => steps[k] >= min && (end - start) / 60000 <= 900 * steps[k]);
    if (!tf) return null;
    const pad = 40 * steps[tf] * 60000;
    return { tf, start: Math.max(0, start - pad), end: Math.min(now, end + pad) };
  }

  // What an account opens on: its newest open trade, or its newest closed one.
  // Expects trades sorted oldest first.
  function defaultTrade(trades) {
    return trades.filter(trade => !trade.closedAt).at(-1) || trades.at(-1);
  }

  function stamp(at) {
    return Number.isFinite(Date.parse(at)) ? new Date(at).toISOString().slice(0, 19).replace("T", " ") : "Time unavailable";
  }
  function render(panel, trade) {
    panel.replaceChildren();
    panel.hidden = !trade;
    if (!trade) return;
    function cell(label, value, detail, tone) {
      const box = document.createElement("div");
      const name = document.createElement("span");
      name.textContent = label;
      const amount = document.createElement("strong");
      amount.textContent = value;
      amount.className = tone;
      const sub = document.createElement("small");
      sub.textContent = detail;
      box.append(name, amount, sub);
      panel.append(box);
    }
    for (const fill of executions(trade)) {
      const entry = fill.label === "Entry";
      const reason = fill.reason ? " · " + fill.reason : "";
      const quantity = fill.size != null ? " · Qty " + fill.size : "";
      cell(fill.label + (entry ? " · " + trade.direction : reason),
        fill.price?.toLocaleString("en-US", { maximumFractionDigits: 12 }) ?? "—",
        stamp(fill.at) + " UTC" + quantity, entry ? (trade.direction === "LONG" ? "tl-up" : "tl-down") : "lc-gold");
    }
    const read = trade.meta?.trial3;
    if (read) {
      const volume = Number.isFinite(read.relativeVolume) ? read.relativeVolume.toFixed(2) + "×" : "Unavailable";
      const delta = Number.isFinite(read.delta) ? read.delta.toLocaleString("en-US", { maximumFractionDigits: 2 }) : "Unavailable";
      cell("Relative volume", volume, "Against previous 20 bars", "");
      cell("3-bar taker delta", delta, "Buys minus sells in quote currency", "");
      cell("Range break", read.structure ? "Yes" : "No", "Previous 20-bar " +
        (read.direction === "LONG" ? "high " : "low ") + read.boundary, "");
    }
    const pnl = trade.closedAt ? trade.pnl : trade.realizedPnl;
    const result = Number.isFinite(pnl) ? pnl.toLocaleString("en-US", { style: "currency", currency: "USD" }) : "—";
    cell(trade.closedAt ? "Net P&L" : "Realized P&L", result, trade.closedAt ?
      (trade.rMultiple == null ? "Closed" : trade.rMultiple + "R · Closed") : (trade.remainingSize == null ? "Open" : "Open · " + trade.remainingSize + " remaining"),
    pnl > 0 ? "tl-up" : pnl < 0 ? "tl-down" : "");
  }
  const api = { barIndex, executions, paperWindow, defaultTrade, stamp, render };
  if (typeof module !== "undefined") module.exports = api;
  else window.TradeReview = api;
})();
