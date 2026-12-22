"use strict";

// connors_rsi2_v1 — Larry Connors' RSI(2), the most widely replicated
// high-win-rate system. Buy a sharp dip inside an uptrend, sell the bounce.

const { rsi } = require("../../signal-screener");
const { defineCandleStrategy, smaAt, fmt } = require("./candle-strategy");

const connorsRsi2V1 = defineCandleStrategy({
  id: "connors_rsi2_v1",
  name: "Connors RSI-2 v1",
  tradesCounterTrend: true,
  shortDescription: "High-win-rate mean-reversion: buys a 2-period RSI washout above the 200 SMA and sells the first bounce.",
  description:
    "Larry Connors' RSI(2). Long when RSI(2) drops under 10 above the 200 SMA, short on the mirror image, out on the first close back across the 5 SMA. The published rules use no stop; this version adds a wide ATR stop because the lab sizes every trade from one.",
  waitingTitle: "WAITING FOR RSI-2 WASHOUT",
  rules: {
    purpose: "Short-term mean reversion inside the larger trend",
    longEntry: "Close above SMA200 with RSI(2) under 10",
    shortEntry: "Close below SMA200 with RSI(2) over 90",
    stop: "4 ATR from entry",
    target: "First close back across SMA5",
  },
  targetAtr: 12,
  defaults: { trendLen: 200, rsiLen: 2, oversold: 10, exitLen: 5, stopAtr: 4, maxBars: 20 },
  schema: [
    { key: "trendLen", label: "Trend SMA", type: "int", min: 20, max: 300, step: 1 },
    { key: "rsiLen", label: "RSI length", type: "int", min: 2, max: 14, step: 1 },
    { key: "oversold", label: "Oversold level", type: "number", min: 1, max: 40, step: 1 },
    { key: "exitLen", label: "Exit SMA", type: "int", min: 2, max: 50, step: 1 },
  ],
  warmup: (o) => Math.max(o.trendLen, o.exitLen, o.rsiLen + 1),
  signal(bars, o, { price }) {
    const closes = bars.map((b) => b.close);
    const trendSma = smaAt(closes, o.trendLen);
    const rsiValue = rsi(closes, o.rsiLen).at(-1);
    return {
      long: price > trendSma && rsiValue < o.oversold,
      short: price < trendSma && rsiValue > 100 - o.oversold,
      indicators: { trendSma, rsi: rsiValue },
      reasons: [
        `Close ${fmt(price)} is ${price > trendSma ? "above" : "below"} SMA${o.trendLen} ${fmt(trendSma)}`,
        `RSI(${o.rsiLen}) ${rsiValue.toFixed(1)}; needs under ${o.oversold} to buy or over ${100 - o.oversold} to short`,
      ],
    };
  },
  exit(bars, o, position) {
    const closes = bars.map((b) => b.close);
    const exitSma = smaAt(closes, o.exitLen);
    const close = closes.at(-1);
    return { close: position.direction === "LONG" ? close > exitSma : close < exitSma, reason: "MEAN_REACHED" };
  },
});

module.exports = { connorsRsi2V1 };
