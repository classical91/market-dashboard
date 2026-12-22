"use strict";

// squeeze_breakout_v1 — volatility compression, then expansion. Bollinger Bands
// inside Keltner Channels mark the squeeze; trade the bar that releases it.

const { atrSeries } = require("../series");
const { ema } = require("../../signal-screener");
const { defineCandleStrategy, smaAt, highest, lowest } = require("./candle-strategy");

function squeezeOn(closes, atrs, emas, end, o) {
  const mean = smaAt(closes, o.bandLen, end);
  let variance = 0;
  for (let i = end - o.bandLen + 1; i <= end; i += 1) variance += (closes[i] - mean) ** 2;
  const deviation = o.bbMult * Math.sqrt(variance / o.bandLen);
  const channel = o.kcMult * atrs[end];
  return mean + deviation < emas[end] + channel && mean - deviation > emas[end] - channel;
}

// Distance of the close from the middle of its recent range and average.
function momentum(bars, closes, end, length) {
  const mid = (highest(bars.map((b) => b.high), length, end) + lowest(bars.map((b) => b.low), length, end)) / 2;
  return closes[end] - (mid + smaAt(closes, length, end)) / 2;
}

const squeezeBreakoutV1 = defineCandleStrategy({
  id: "squeeze_breakout_v1",
  name: "Squeeze Breakout v1",
  shortDescription: "Volatility breakout: waits for Bollinger Bands inside Keltner Channels, then trades the release.",
  description:
    "Bollinger(20,2) inside Keltner(20,1.5) for at least 6 bars marks compression. The first bar outside it is traded in the direction of rising or falling momentum, and closed when momentum crosses back through zero.",
  waitingTitle: "WAITING FOR SQUEEZE RELEASE",
  rules: {
    purpose: "Trade expansion out of compression",
    longEntry: "Squeeze of 6+ bars releases with momentum positive and rising",
    shortEntry: "Squeeze of 6+ bars releases with momentum negative and falling",
    stop: "2.5 ATR from entry",
    target: "Momentum crosses back through zero",
  },
  targetAtr: 30,
  defaults: { bandLen: 20, bbMult: 2, kcMult: 1.5, minSqueeze: 6, stopAtr: 2.5, maxBars: 60 },
  schema: [
    { key: "bandLen", label: "Band length", type: "int", min: 10, max: 60, step: 1 },
    { key: "bbMult", label: "Bollinger deviation", type: "number", min: 1, max: 4, step: 0.1 },
    { key: "kcMult", label: "Keltner multiplier", type: "number", min: 0.5, max: 4, step: 0.1 },
    { key: "minSqueeze", label: "Minimum squeeze bars", type: "int", min: 1, max: 40, step: 1 },
  ],
  warmup: (o) => o.bandLen * 3 + o.minSqueeze,
  signal(bars, o) {
    const closes = bars.map((b) => b.close);
    const atrs = atrSeries(bars, o.bandLen);
    const emas = ema(closes, o.bandLen);
    const last = bars.length - 1;
    const on = squeezeOn(closes, atrs, emas, last, o);
    let squeezeBars = 0;
    while (squeezeBars < o.minSqueeze && squeezeOn(closes, atrs, emas, last - 1 - squeezeBars, o)) squeezeBars += 1;
    const now = momentum(bars, closes, last, o.bandLen);
    const before = momentum(bars, closes, last - 1, o.bandLen);
    const released = !on && squeezeBars >= o.minSqueeze;
    return {
      long: released && now > 0 && now > before,
      short: released && now < 0 && now < before,
      indicators: { squeezeOn: on, released, momentum: now },
      reasons: [
        on ? "Squeeze is on: volatility is compressed" : released ? "Squeeze released this bar" : "No squeeze release",
        `Momentum is ${now > 0 ? "positive" : "negative"} and ${now > before ? "rising" : "falling"}`,
      ],
    };
  },
  exit(bars, o, position) {
    const closes = bars.map((b) => b.close);
    const now = momentum(bars, closes, bars.length - 1, o.bandLen);
    return { close: position.direction === "LONG" ? now < 0 : now > 0, reason: "MOMENTUM_FADED" };
  },
});

module.exports = { squeezeBreakoutV1 };
