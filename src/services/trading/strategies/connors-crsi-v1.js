"use strict";

// connors_crsi_v1 — ConnorsRSI(3,2,100): the average of a short RSI, the RSI of
// the up/down streak length, and where the latest move ranks in the last 100.

const { rsi } = require("../../signal-screener");
const { defineCandleStrategy, smaAt, fmt } = require("./candle-strategy");

function connorsRsi(closes, o) {
  const streaks = [0];
  for (let i = 1; i < closes.length; i += 1) {
    const prev = streaks[i - 1];
    if (closes[i] > closes[i - 1]) streaks.push(prev > 0 ? prev + 1 : 1);
    else if (closes[i] < closes[i - 1]) streaks.push(prev < 0 ? prev - 1 : -1);
    else streaks.push(0);
  }
  const last = closes.length - 1;
  const change = (i) => closes[i] / closes[i - 1] - 1;
  const latest = change(last);
  let below = 0;
  for (let i = last - o.rankLen; i < last; i += 1) if (change(i) < latest) below += 1;
  return (rsi(closes, o.rsiLen)[last] + rsi(streaks, o.streakLen)[last] + (below / o.rankLen) * 100) / 3;
}

const connorsCrsiV1 = defineCandleStrategy({
  id: "connors_crsi_v1",
  name: "ConnorsRSI v1",
  tradesCounterTrend: true,
  shortDescription: "High-win-rate mean-reversion: buys an extreme three-part ConnorsRSI reading above the 200 SMA.",
  description:
    "ConnorsRSI(3,2,100) blends price RSI, streak RSI and the percentile rank of the latest move. Long under 10 above the 200 SMA, out over 70; shorts mirror it. A wide ATR stop is added because the lab sizes every trade from one.",
  waitingTitle: "WAITING FOR CONNORSRSI EXTREME",
  rules: {
    purpose: "Mean reversion after an unusually fast, persistent move",
    longEntry: "Close above SMA200 with ConnorsRSI under 10",
    shortEntry: "Close below SMA200 with ConnorsRSI over 90",
    stop: "4 ATR from entry",
    target: "ConnorsRSI back over 70 (under 30 for shorts)",
  },
  targetAtr: 12,
  defaults: { trendLen: 200, rsiLen: 3, streakLen: 2, rankLen: 100, oversold: 10, exitLevel: 70, stopAtr: 4, maxBars: 20 },
  schema: [
    { key: "trendLen", label: "Trend SMA", type: "int", min: 20, max: 300, step: 1 },
    { key: "rsiLen", label: "RSI length", type: "int", min: 2, max: 14, step: 1 },
    { key: "streakLen", label: "Streak RSI length", type: "int", min: 2, max: 14, step: 1 },
    { key: "rankLen", label: "Rank lookback", type: "int", min: 20, max: 200, step: 1 },
    { key: "oversold", label: "Oversold level", type: "number", min: 1, max: 40, step: 1 },
    { key: "exitLevel", label: "Exit level", type: "number", min: 40, max: 95, step: 1 },
  ],
  warmup: (o) => Math.max(o.trendLen, o.rankLen + 2),
  signal(bars, o, { price }) {
    const closes = bars.map((b) => b.close);
    const trendSma = smaAt(closes, o.trendLen);
    const crsi = connorsRsi(closes, o);
    return {
      long: price > trendSma && crsi < o.oversold,
      short: price < trendSma && crsi > 100 - o.oversold,
      indicators: { trendSma, crsi },
      reasons: [
        `Close ${fmt(price)} is ${price > trendSma ? "above" : "below"} SMA${o.trendLen} ${fmt(trendSma)}`,
        `ConnorsRSI ${crsi.toFixed(1)}; needs under ${o.oversold} to buy or over ${100 - o.oversold} to short`,
      ],
    };
  },
  exit(bars, o, position) {
    const crsi = connorsRsi(bars.map((b) => b.close), o);
    return { close: position.direction === "LONG" ? crsi > o.exitLevel : crsi < 100 - o.exitLevel, reason: "MEAN_REACHED" };
  },
});

module.exports = { connorsCrsiV1, connorsRsi };
