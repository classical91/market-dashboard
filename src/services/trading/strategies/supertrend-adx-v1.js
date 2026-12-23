"use strict";

// supertrend_adx_v1 — ride a Supertrend flip while ADX says a trend exists.
// Few winners, large ones: the counterweight to the mean-reversion accounts.

const { adxSeries } = require("../../signal-screener");
const { atrSeries } = require("../series");
const { defineCandleStrategy, fmt } = require("./candle-strategy");

// Returns the last two bars' state: { line, up }.
function supertrend(bars, length, multiplier) {
  const atrs = atrSeries(bars, length);
  let upper = null;
  let lower = null;
  let up = true;
  let previous = null;
  let current = null;
  for (let i = length; i < bars.length; i += 1) {
    const mid = (bars[i].high + bars[i].low) / 2;
    const rawUpper = mid + multiplier * atrs[i];
    const rawLower = mid - multiplier * atrs[i];
    const priorClose = bars[i - 1].close;
    const nextUpper = upper === null || rawUpper < upper || priorClose > upper ? rawUpper : upper;
    const nextLower = lower === null || rawLower > lower || priorClose < lower ? rawLower : lower;
    if (up && bars[i].close < nextLower) up = false;
    else if (!up && bars[i].close > nextUpper) up = true;
    upper = nextUpper;
    lower = nextLower;
    previous = current;
    current = { up, line: up ? lower : upper };
  }
  return { previous, current };
}

const supertrendAdxV1 = defineCandleStrategy({
  id: "supertrend_adx_v1",
  name: "Supertrend ADX v1",
  shortDescription: "Trend-following: enters a fresh Supertrend flip with ADX confirmation and trails the Supertrend line.",
  description:
    "Supertrend(10,3) flip entries, taken only when ADX(14) is above 20. The stop trails the Supertrend line and the trade closes on the opposite flip. Expect a low win rate carried by a few large winners.",
  waitingTitle: "WAITING FOR SUPERTREND FLIP",
  rules: {
    purpose: "Volatility-adjusted trend following",
    longEntry: "Supertrend flips up with ADX above 20",
    shortEntry: "Supertrend flips down with ADX above 20",
    stop: "3 ATR, then trailed along the Supertrend line",
    target: "Opposite Supertrend flip",
  },
  targetAtr: 30,
  defaults: { stLen: 10, stMult: 3, adxLen: 14, adxMin: 20, stopAtr: 3, maxBars: 300 },
  schema: [
    { key: "stLen", label: "Supertrend length", type: "int", min: 5, max: 50, step: 1 },
    { key: "stMult", label: "Supertrend multiplier", type: "number", min: 1, max: 8, step: 0.1 },
    { key: "adxLen", label: "ADX length", type: "int", min: 5, max: 50, step: 1 },
    { key: "adxMin", label: "Minimum ADX", type: "number", min: 0, max: 60, step: 1 },
  ],
  warmup: (o) => Math.max(o.stLen * 10, o.adxLen * 5),
  signal(bars, o) {
    const { previous, current } = supertrend(bars, o.stLen, o.stMult);
    const adx = adxSeries(bars, o.adxLen).at(-1);
    const flipped = current.up !== previous.up;
    const trending = adx >= o.adxMin;
    return {
      long: flipped && current.up && trending,
      short: flipped && !current.up && trending,
      indicators: { supertrend: current.line, trendUp: current.up, flipped, adx },
      reasons: [
        `Supertrend is ${current.up ? "up" : "down"} at ${fmt(current.line)}${flipped ? ", flipped this bar" : ""}`,
        `ADX ${Number(adx).toFixed(1)}; needs at least ${o.adxMin}`,
      ],
    };
  },
  exit(bars, o, position) {
    const { current } = supertrend(bars, o.stLen, o.stMult);
    const long = position.direction === "LONG";
    if (current.up !== long) return { close: true, reason: "TREND_FLIP" };
    return { stopLoss: current.line };
  },
});

module.exports = { supertrendAdxV1, supertrend };
