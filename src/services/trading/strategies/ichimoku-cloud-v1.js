"use strict";

// ichimoku_cloud_v1 — the classic 9/26/52 cloud breakout.

const { defineCandleStrategy, highest, lowest, fmt } = require("./candle-strategy");

function midpoint(highs, lows, length, end) {
  return (highest(highs, length, end) + lowest(lows, length, end)) / 2;
}

function cloudAt(highs, lows, end, o) {
  // The cloud over this bar was projected forward from `baseLen` bars ago.
  const origin = end - o.baseLen;
  const a = (midpoint(highs, lows, o.convLen, origin) + midpoint(highs, lows, o.baseLen, origin)) / 2;
  const b = midpoint(highs, lows, o.spanLen, origin);
  return { top: Math.max(a, b), bottom: Math.min(a, b) };
}

const ichimokuCloudV1 = defineCandleStrategy({
  id: "ichimoku_cloud_v1",
  name: "Ichimoku Cloud v1",
  shortDescription: "Trend-following: enters a fresh close through the Ichimoku cloud and exits back across the base line.",
  description:
    "Ichimoku 9/26/52. Long on the first close above the cloud with the conversion line over the base line, out on a close under the base line; shorts mirror it. Expect a low win rate carried by a few large winners.",
  waitingTitle: "WAITING FOR CLOUD BREAK",
  rules: {
    purpose: "Trend following through a projected support and resistance zone",
    longEntry: "First close above the cloud, conversion line over base line",
    shortEntry: "First close below the cloud, conversion line under base line",
    stop: "3 ATR from entry",
    target: "Close back across the base line",
  },
  targetAtr: 30,
  defaults: { convLen: 9, baseLen: 26, spanLen: 52, stopAtr: 3, maxBars: 200 },
  schema: [
    { key: "convLen", label: "Conversion length", type: "int", min: 3, max: 60, step: 1 },
    { key: "baseLen", label: "Base length", type: "int", min: 5, max: 120, step: 1 },
    { key: "spanLen", label: "Span B length", type: "int", min: 10, max: 240, step: 1 },
  ],
  warmup: (o) => Math.max(o.spanLen, o.baseLen, o.convLen) + o.baseLen + 1,
  signal(bars, o, { price }) {
    const highs = bars.map((b) => b.high);
    const lows = bars.map((b) => b.low);
    const last = bars.length - 1;
    const cloud = cloudAt(highs, lows, last, o);
    const prior = cloudAt(highs, lows, last - 1, o);
    const previousClose = bars[last - 1].close;
    const conversion = midpoint(highs, lows, o.convLen, last);
    const base = midpoint(highs, lows, o.baseLen, last);
    return {
      long: price > cloud.top && previousClose <= prior.top && conversion > base,
      short: price < cloud.bottom && previousClose >= prior.bottom && conversion < base,
      indicators: { cloudTop: cloud.top, cloudBottom: cloud.bottom, conversion, base },
      reasons: [
        `Close ${fmt(price)} against a cloud of ${fmt(cloud.bottom)} to ${fmt(cloud.top)}`,
        `Conversion line is ${conversion > base ? "over" : "under"} the base line`,
      ],
    };
  },
  exit(bars, o, position) {
    const last = bars.length - 1;
    const base = midpoint(bars.map((b) => b.high), bars.map((b) => b.low), o.baseLen, last);
    const close = bars[last].close;
    return { close: position.direction === "LONG" ? close < base : close > base, reason: "BASE_LINE_LOST" };
  },
});

module.exports = { ichimokuCloudV1 };
