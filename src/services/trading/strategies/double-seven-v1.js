"use strict";

// double_seven_v1 — Connors and Alvarez's "Double 7s". No oscillator at all:
// buy a 7-bar closing low in an uptrend, sell a 7-bar closing high.

const { defineCandleStrategy, smaAt, highest, lowest, fmt } = require("./candle-strategy");

const doubleSevenV1 = defineCandleStrategy({
  id: "double_seven_v1",
  name: "Double 7s v1",
  tradesCounterTrend: true,
  shortDescription: "High-win-rate mean-reversion: buys a 7-bar closing low above the 200 SMA and sells a 7-bar closing high.",
  description:
    "Connors and Alvarez's Double 7s. Long on the lowest close of 7 bars above the 200 SMA, out on the highest close of 7 bars; shorts mirror it. A wide ATR stop is added because the lab sizes every trade from one.",
  waitingTitle: "WAITING FOR 7-BAR EXTREME",
  rules: {
    purpose: "Pullback buying with a symmetrical exit",
    longEntry: "Close above SMA200 and at its lowest close in 7 bars",
    shortEntry: "Close below SMA200 and at its highest close in 7 bars",
    stop: "4 ATR from entry",
    target: "Opposite 7-bar closing extreme",
  },
  targetAtr: 12,
  defaults: { trendLen: 200, lookback: 7, stopAtr: 4, maxBars: 40 },
  schema: [
    { key: "trendLen", label: "Trend SMA", type: "int", min: 20, max: 300, step: 1 },
    { key: "lookback", label: "Lookback bars", type: "int", min: 3, max: 50, step: 1 },
  ],
  warmup: (o) => Math.max(o.trendLen, o.lookback),
  signal(bars, o, { price }) {
    const closes = bars.map((b) => b.close);
    const trendSma = smaAt(closes, o.trendLen);
    const low = lowest(closes, o.lookback);
    const high = highest(closes, o.lookback);
    return {
      long: price > trendSma && price <= low,
      short: price < trendSma && price >= high,
      indicators: { trendSma, closingLow: low, closingHigh: high },
      reasons: [
        `Close ${fmt(price)} is ${price > trendSma ? "above" : "below"} SMA${o.trendLen} ${fmt(trendSma)}`,
        `${o.lookback}-bar closing range is ${fmt(low)} to ${fmt(high)}`,
      ],
    };
  },
  exit(bars, o, position) {
    const closes = bars.map((b) => b.close);
    const close = closes.at(-1);
    return {
      close: position.direction === "LONG" ? close >= highest(closes, o.lookback) : close <= lowest(closes, o.lookback),
      reason: "OPPOSITE_EXTREME",
    };
  },
});

module.exports = { doubleSevenV1 };
