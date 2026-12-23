"use strict";

// triple_rsi_v1 — the "Triple RSI" pullback. The highest win rate commonly
// published for a simple rule set, on index ETFs and on few trades.

const { rsi } = require("../../signal-screener");
const { defineCandleStrategy, smaAt, fmt } = require("./candle-strategy");

const tripleRsiV1 = defineCandleStrategy({
  id: "triple_rsi_v1",
  name: "Triple RSI v1",
  tradesCounterTrend: true,
  shortDescription: "High-win-rate mean-reversion: buys three falling RSI-5 readings under 30 above the 200 SMA.",
  description:
    "Triple RSI. Long when RSI(5) is under 30, has fallen three bars running and started that fall under 60, all above the 200 SMA; out when RSI(5) is back over 50. Shorts mirror it. A wide ATR stop is added because the lab sizes every trade from one.",
  waitingTitle: "WAITING FOR THIRD FALLING RSI",
  rules: {
    purpose: "Mean reversion after an orderly multi-bar decline",
    longEntry: "Close above SMA200, RSI(5) under 30 after three falls from under 60",
    shortEntry: "Close below SMA200, RSI(5) over 70 after three rises from over 40",
    stop: "4 ATR from entry",
    target: "RSI(5) back across 50",
  },
  targetAtr: 12,
  defaults: { trendLen: 200, rsiLen: 5, oversold: 30, startLevel: 60, stopAtr: 4, maxBars: 20 },
  schema: [
    { key: "trendLen", label: "Trend SMA", type: "int", min: 20, max: 300, step: 1 },
    { key: "rsiLen", label: "RSI length", type: "int", min: 2, max: 21, step: 1 },
    { key: "oversold", label: "Oversold level", type: "number", min: 5, max: 45, step: 1 },
    { key: "startLevel", label: "Maximum starting RSI", type: "number", min: 45, max: 90, step: 1 },
  ],
  warmup: (o) => Math.max(o.trendLen, o.rsiLen + 4),
  signal(bars, o, { price }) {
    const closes = bars.map((b) => b.close);
    const trendSma = smaAt(closes, o.trendLen);
    const [start, a, b, now] = rsi(closes, o.rsiLen).slice(-4);
    const falling = start > a && a > b && b > now;
    const rising = start < a && a < b && b < now;
    return {
      long: price > trendSma && falling && now < o.oversold && start < o.startLevel,
      short: price < trendSma && rising && now > 100 - o.oversold && start > 100 - o.startLevel,
      indicators: { trendSma, rsi: now, rsiStart: start, falling, rising },
      reasons: [
        `Close ${fmt(price)} is ${price > trendSma ? "above" : "below"} SMA${o.trendLen} ${fmt(trendSma)}`,
        `RSI(${o.rsiLen}) went ${[start, a, b, now].map((v) => v.toFixed(0)).join(" > ")}`,
      ],
    };
  },
  exit(bars, o, position) {
    const now = rsi(bars.map((b) => b.close), o.rsiLen).at(-1);
    return { close: position.direction === "LONG" ? now > 50 : now < 50, reason: "MEAN_REACHED" };
  },
});

module.exports = { tripleRsiV1 };
