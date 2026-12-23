"use strict";

const { squeezeBreakoutV1: base } = require("./squeeze-breakout-v1");

// The control and every filter see the same release, stop and exit. Compute
// evidence only on a candidate, using completed bars through the decision.
function evidenceAt(candles, index, direction) {
  const bar = candles[index];
  const previous = candles.slice(index - 20, index);
  const mean = previous.every(b => Number.isFinite(b.volume) && b.volume >= 0)
    ? previous.reduce((sum, b) => sum + b.volume, 0) / 20 : null;
  const relativeVolume = mean > 0 && Number.isFinite(bar.volume) && bar.volume >= 0 ? bar.volume / mean : null;
  const recent = candles.slice(index - 2, index + 1);
  const validFlow = recent.every(b => Number.isFinite(b.quoteVolume) && b.quoteVolume > 0 &&
    Number.isFinite(b.takerBuyQuote) && b.takerBuyQuote >= 0 && b.takerBuyQuote <= b.quoteVolume);
  const delta = validFlow ? recent.reduce((sum, b) => sum + 2 * b.takerBuyQuote - b.quoteVolume, 0) : null;
  const long = direction === "LONG";
  const boundary = long ? Math.max(...previous.map(b => b.high)) : Math.min(...previous.map(b => b.low));
  return {
    closeTime: bar.closeTime, direction, relativeVolume, delta, boundary, close: bar.close,
    volume: relativeVolume !== null && relativeVolume >= 1.5,
    flow: delta !== null && (long ? delta > 0 : delta < 0),
    structure: long ? bar.close > boundary : bar.close < boundary,
  };
}

const rules = {
  volume: "Volume at least 1.5× the previous 20-bar mean",
  flow: "Three-bar net taker quote volume in the trade direction",
  structure: "Close beyond the previous 20-bar range in the trade direction",
};

function variant(key, name, filters) {
  const id = "trial3_" + key + "_v1";
  const rule = filters.map(f => rules[f]).join(" + ") || "Original squeeze release without extra filters";
  return {
    ...base, id, name,
    shortDescription: filters.length > 1 ? "Require high volume, directional order flow and a 20-bar range break." : rule + ".",
    description: base.description + " Trial 3 entry rule — " + rule + ".",
    describeRules() {
      const original = base.describeRules();
      return { ...original, longEntry: original.longEntry + ". " + rule, shortEntry: original.shortEntry + ". " + rule };
    },
    evaluate(candles, index, context) {
      const signal = { ...base.evaluate(candles, index, context), strategy: id };
      if (signal.signal === "FLAT") return signal;
      const evidence = evidenceAt(candles, index, signal.signal);
      const failed = filters.filter(f => !evidence[f]);
      signal.indicators.trial3 = { ...evidence, failed };
      if (!failed.length) return signal;
      const reasons = failed.map(f => {
        if (f === "flow" && evidence.delta === null) return "Taker volume unavailable";
        if (f === "volume" && evidence.relativeVolume === null) return "Relative volume unavailable";
        return rules[f] + " required";
      });
      return { ...signal, signal: "FLAT", stopHint: null, targetHint: null,
        reasons: [...signal.reasons, reasons.join(". ")] };
    },
  };
}

module.exports = [
  variant("control", "Squeeze · Control", []),
  variant("volume", "Squeeze · Volume", ["volume"]),
  variant("flow", "Squeeze · Order flow", ["flow"]),
  variant("structure", "Squeeze · Range break", ["structure"]),
  variant("combined", "Squeeze · All three", ["volume", "flow", "structure"]),
];
