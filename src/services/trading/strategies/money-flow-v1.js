"use strict";

// money_flow_v1 — Chaikin Money Flow with the trend. The only account here
// whose trigger is volume rather than price.

const { ema } = require("../../signal-screener");
const { defineCandleStrategy, fmt } = require("./candle-strategy");

function cmf(bars, length, end) {
  let flow = 0;
  let volume = 0;
  for (let i = end - length + 1; i <= end; i += 1) {
    const range = bars[i].high - bars[i].low;
    if (range > 0) flow += ((2 * bars[i].close - bars[i].high - bars[i].low) / range) * bars[i].volume;
    volume += bars[i].volume;
  }
  return volume > 0 ? flow / volume : 0;
}

const moneyFlowV1 = defineCandleStrategy({
  id: "money_flow_v1",
  name: "Chaikin Money Flow v1",
  shortDescription: "Volume-led trend-following: enters when Chaikin Money Flow turns decisively with the 100 EMA trend.",
  description:
    "Chaikin Money Flow(20) crossing 0.10 in the direction of the 100 EMA, so buying pressure and trend agree. Closed when money flow crosses back through zero.",
  waitingTitle: "WAITING FOR MONEY FLOW",
  rules: {
    purpose: "Follow trends that volume confirms",
    longEntry: "Close above EMA100 as CMF(20) crosses above 0.10",
    shortEntry: "Close below EMA100 as CMF(20) crosses below -0.10",
    stop: "3 ATR from entry",
    target: "CMF back through zero",
  },
  targetAtr: 30,
  defaults: { flowLen: 20, flowLevel: 0.1, trendLen: 100, stopAtr: 3, maxBars: 120 },
  schema: [
    { key: "flowLen", label: "CMF length", type: "int", min: 5, max: 100, step: 1 },
    { key: "flowLevel", label: "CMF entry level", type: "number", min: 0.01, max: 0.5, step: 0.01 },
    { key: "trendLen", label: "Trend EMA", type: "int", min: 10, max: 200, step: 1 },
  ],
  warmup: (o) => Math.max(o.trendLen, o.flowLen + 1),
  signal(bars, o, { price }) {
    const last = bars.length - 1;
    const now = cmf(bars, o.flowLen, last);
    const before = cmf(bars, o.flowLen, last - 1);
    const trendEma = ema(bars.map((b) => b.close), o.trendLen)[last];
    return {
      long: price > trendEma && now > o.flowLevel && before <= o.flowLevel,
      short: price < trendEma && now < -o.flowLevel && before >= -o.flowLevel,
      indicators: { cmf: now, trendEma },
      reasons: [
        `Close ${fmt(price)} is ${price > trendEma ? "above" : "below"} EMA${o.trendLen} ${fmt(trendEma)}`,
        `CMF(${o.flowLen}) ${now.toFixed(3)}; triggers on a cross of +/-${o.flowLevel}`,
      ],
    };
  },
  exit(bars, o, position) {
    const now = cmf(bars, o.flowLen, bars.length - 1);
    return { close: position.direction === "LONG" ? now < 0 : now > 0, reason: "FLOW_REVERSED" };
  },
});

module.exports = { moneyFlowV1 };
