"use strict";

// Shared scaffolding for candle strategies that trade their OWN rules end to
// end: entry, protective stop, and a signal-based exit.
//
// A strategy file supplies the rules; this supplies what every one of them has
// to get right and none of them should be re-implementing: the lookahead
// barrier, warmup, option validation from the schema the UI renders, the
// fee-versus-volatility gate, and the registry's signal shape.

const { atr } = require("../../decision-engine");
const { checkPositiveInt, checkPositiveNumber } = require("./option-checks");

// Every indicator is computed over at most this many trailing bars. The live
// feed returns 500, so a recursive indicator (EMA, RSI, ADX) seeded from the
// front of a multi-year replay would differ from the same bar evaluated live.
const WINDOW_BARS = 420;

const COMMON_DEFAULTS = Object.freeze({
  atrLen: 14,
  // Refuse markets too quiet to pay for the round trip. Baseline costs are
  // about 0.16% of notional per round trip, so with a 0.5% ATR a typical bar
  // moves roughly three times what the trade costs. Trial 1 ran on 1m candles,
  // where fees were larger than the move being traded.
  minAtrPct: 0.5,
  allowShorts: true,
});

const COMMON_SCHEMA = Object.freeze([
  { key: "atrLen", label: "ATR length", type: "int", min: 2, max: 100, step: 1 },
  { key: "stopAtr", label: "Stop (ATR)", type: "number", min: 0.5, max: 20, step: 0.1 },
  { key: "maxBars", label: "Time stop (bars)", type: "int", min: 1, max: 1000, step: 1 },
  { key: "minAtrPct", label: "Minimum ATR %", type: "number", min: 0, max: 20, step: 0.1 },
  { key: "allowShorts", label: "Allow shorts", type: "boolean" },
]);

function smaAt(values, length, end = values.length - 1) {
  if (end < length - 1) return null;
  let sum = 0;
  for (let i = end - length + 1; i <= end; i += 1) sum += values[i];
  return sum / length;
}

function highest(values, length, end = values.length - 1) {
  let out = -Infinity;
  for (let i = Math.max(0, end - length + 1); i <= end; i += 1) out = Math.max(out, values[i]);
  return out;
}

function lowest(values, length, end = values.length - 1) {
  let out = Infinity;
  for (let i = Math.max(0, end - length + 1); i <= end; i += 1) out = Math.min(out, values[i]);
  return out;
}

function windowAt(candles, index) {
  return candles.slice(Math.max(0, index + 1 - WINDOW_BARS), index + 1);
}

// Prices here run from 0.00001 to 100,000, so fixed decimals are wrong.
function fmt(value) {
  return Number.isFinite(value) ? String(Number(value.toPrecision(6))) : "n/a";
}

/**
 * Build a registry strategy.
 *
 *   warmup(options)            bars needed before the rules mean anything
 *   signal(bars, options, ctx) { long, short, reasons, indicators }
 *   exit(bars, options, pos)   { close, reason, stopLoss } or null
 *   targetAtr                  a far backstop; signal exits do the real work
 */
function defineCandleStrategy(spec) {
  const defaults = Object.freeze({ ...COMMON_DEFAULTS, ...spec.defaults });
  const schema = Object.freeze([...spec.schema, ...COMMON_SCHEMA]);

  function warmupFor(options = {}) {
    const merged = { ...defaults, ...options };
    return Math.max(spec.warmup(merged), Number(merged.atrLen) + 1) + 2;
  }

  function validateOptions(options = {}) {
    for (const field of schema) {
      if (options[field.key] === undefined) continue;
      if (field.type === "boolean") {
        if (typeof options[field.key] !== "boolean") return `${field.key} must be true or false`;
        continue;
      }
      const problem = field.type === "int"
        ? checkPositiveInt(options, field.key, { min: field.min, max: field.max })
        : checkPositiveNumber(options, field.key, { min: field.min, max: field.max, exclusiveMin: false });
      if (problem) return problem;
    }
    const needed = warmupFor(options);
    return needed > WINDOW_BARS ? `these lengths need ${needed} bars; the most a live feed can supply is ${WINDOW_BARS}` : null;
  }

  function result(fields) {
    return {
      signal: "FLAT", strategy: spec.id, price: null, error: null, reasons: [], indicators: {},
      confidence: null, stopHint: null, targetHint: null, ...fields,
    };
  }

  return {
    id: spec.id,
    name: spec.name,
    version: spec.version || "1.0.0",
    status: "backtest",
    supportsBacktest: true,
    supportsLiveScanner: false,
    supportsLiveResearch: true,
    tradesCounterTrend: spec.tradesCounterTrend === true,
    singlePositionPerSymbol: true,
    optionSchema: schema,
    defaultOptions: defaults,
    requiredWarmupBars: warmupFor(),
    warmupFor,
    validateOptions,
    shortDescription: spec.shortDescription,
    description: spec.description,
    waitingTitle: spec.waitingTitle,

    describeRules() {
      return {
        ...spec.rules,
        costGate: `ATR must be at least ${defaults.minAtrPct}% of price`,
        positionSizing: "Fixed fractional risk with account-local safety limits",
      };
    },

    evaluate(candles, index, context = {}) {
      const options = { ...defaults, ...(context.options || {}) };
      const needed = warmupFor(options);
      const bars = windowAt(candles, index);
      const price = bars.length ? bars[bars.length - 1].close : null;
      if (bars.length < needed) {
        return result({ price, error: `Need at least ${needed} closed candles, have ${bars.length}` });
      }
      const atrValue = atr(bars, options.atrLen);
      if (!(atrValue > 0)) return result({ price, error: "ATR not warmed up yet" });

      const read = spec.signal(bars, options, { atr: atrValue, price });
      const atrPct = (atrValue / price) * 100;
      const indicators = { ...read.indicators, atr: atrValue, atrPct };
      const reasons = [...read.reasons];
      const direction = read.long ? "LONG" : read.short && options.allowShorts ? "SHORT" : null;
      if (!direction) {
        if (read.short) reasons.push("Short setup ignored: shorts are off");
        return result({ price, reasons, indicators });
      }
      if (atrPct < options.minAtrPct) {
        reasons.push(`${direction} setup refused: ATR ${atrPct.toFixed(2)}% is under ${options.minAtrPct}%, too small to pay for fees`);
        return result({ price, reasons, indicators });
      }
      const sign = direction === "LONG" ? 1 : -1;
      return result({
        signal: direction,
        price,
        reasons,
        indicators,
        stopHint: price - sign * options.stopAtr * atrValue,
        // A short's backstop cannot sit at or below zero.
        targetHint: Math.max(price + sign * spec.targetAtr * atrValue, price * 0.05),
      });
    },

    // Called at each candle close while a position is open, in replay and in
    // the live demo runner alike, so both leave trades by the same rule.
    managePosition(candles, index, position, context = {}) {
      const options = { ...defaults, ...(context.options || {}) };
      const bars = windowAt(candles, index);
      const openedAt = new Date(position.openedAt).getTime();
      let barsHeld = 0;
      for (let i = bars.length - 1; i >= 0 && bars[i].closeTime > openedAt; i -= 1) barsHeld += 1;
      // The entry candle's own close is the entry, not an exit decision.
      if (!barsHeld || bars.length < warmupFor(options)) return null;
      const read = spec.exit(bars, options, position) || {};
      if (read.close) return { closeAtMarket: true, closeReason: read.reason || "SIGNAL_EXIT", barsHeld };
      if (barsHeld >= options.maxBars) return { closeAtMarket: true, closeReason: "TIME_STOP", barsHeld };
      if (!Number.isFinite(read.stopLoss)) return null;
      // A trailing stop only ever tightens.
      const long = position.direction === "LONG";
      const tighter = long ? read.stopLoss > position.stopLoss : read.stopLoss < position.stopLoss;
      return tighter ? { stopLoss: read.stopLoss, barsHeld } : null;
    },
  };
}

module.exports = { WINDOW_BARS, defineCandleStrategy, smaAt, highest, lowest, fmt };
