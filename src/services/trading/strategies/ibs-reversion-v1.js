"use strict";

// ibs_reversion_v1 — Internal Bar Strength. Where a bar closes inside its own
// range: 0 is the low, 1 is the high. A weak close in an uptrend tends to be
// followed by a better one.

const { defineCandleStrategy, smaAt, fmt } = require("./candle-strategy");

function ibs(bar) {
  const range = bar.high - bar.low;
  return range > 0 ? (bar.close - bar.low) / range : 0.5;
}

const ibsReversionV1 = defineCandleStrategy({
  id: "ibs_reversion_v1",
  name: "Internal Bar Strength v1",
  tradesCounterTrend: true,
  shortDescription: "High-win-rate mean-reversion: buys a close near the bar low above the 200 SMA and exits on strength.",
  description:
    "Internal Bar Strength. Long when a bar closes in the bottom fifth of its range above the 200 SMA, out when a bar closes above the previous high; shorts mirror it. A wide ATR stop is added because the lab sizes every trade from one.",
  waitingTitle: "WAITING FOR WEAK CLOSE",
  rules: {
    purpose: "One-to-few-bar mean reversion",
    longEntry: "Close above SMA200 and in the bottom 20% of the bar",
    shortEntry: "Close below SMA200 and in the top 20% of the bar",
    stop: "3 ATR from entry",
    target: "Close beyond the previous bar's extreme",
  },
  targetAtr: 12,
  defaults: { trendLen: 200, weakLevel: 0.2, stopAtr: 3, maxBars: 15 },
  schema: [
    { key: "trendLen", label: "Trend SMA", type: "int", min: 20, max: 300, step: 1 },
    { key: "weakLevel", label: "IBS entry level", type: "number", min: 0.02, max: 0.45, step: 0.01 },
  ],
  warmup: (o) => o.trendLen,
  signal(bars, o, { price }) {
    const trendSma = smaAt(bars.map((b) => b.close), o.trendLen);
    const strength = ibs(bars.at(-1));
    return {
      long: price > trendSma && strength < o.weakLevel,
      short: price < trendSma && strength > 1 - o.weakLevel,
      indicators: { trendSma, ibs: strength },
      reasons: [
        `Close ${fmt(price)} is ${price > trendSma ? "above" : "below"} SMA${o.trendLen} ${fmt(trendSma)}`,
        `IBS ${strength.toFixed(2)}; needs under ${o.weakLevel} to buy or over ${(1 - o.weakLevel).toFixed(2)} to short`,
      ],
    };
  },
  exit(bars, o, position) {
    const close = bars.at(-1).close;
    const previous = bars.at(-2);
    return { close: position.direction === "LONG" ? close > previous.high : close < previous.low, reason: "STRENGTH_EXIT" };
  },
});

module.exports = { ibsReversionV1 };
