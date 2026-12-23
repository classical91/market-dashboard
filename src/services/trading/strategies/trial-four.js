"use strict";

const { emaVwapRsiV1: emaBase } = require("./ema-vwap-rsi-v1");
const { bbMeanReversionV4: bbBase, indicatorsAt, aggregateClosedHtf } = require("./bb-mean-reversion-v4");
const { ema } = require("../../signal-screener");
const { atr } = require("../../decision-engine");
const { WINDOW_BARS } = require("./candle-strategy");

const intervals = { "15m": "1h", "1h": "4h", "4h": "1D" };
const warmup = 320; // includes at least 50 fully closed higher-timeframe bars
const windowAt = (bars, i) => bars.slice(Math.max(0, i + 1 - WINDOW_BARS), i + 1);

function flat(read, reason) {
  return { ...read, signal: "FLAT", confidence: null, stopHint: null, targetHint: null, reasons: [reason] };
}

function trial(key, name, rule, base, evaluate, managePosition) {
  const id = "trial4_" + key + "_v1";
  return {
    id, name, version: "1.0.0", status: "backtest", supportsBacktest: true,
    supportsLiveResearch: false, supportsLiveScanner: false, singlePositionPerSymbol: true,
    tradesCounterTrend: base === bbBase, supportedIntervals: Object.keys(intervals),
    requiredWarmupBars: warmup, optionSchema: [], defaultOptions: {},
    shortDescription: rule, description: rule + " Fixed settings for 15m, 1h and 4h. Higher intervals are 1h, 4h and daily respectively.",
    waitingTitle: "WAITING FOR " + name.toUpperCase(),
    describeRules() {
      const original = base.describeRules();
      return { ...original, purpose: name, looksFor: rule, positionSizing: "0.5% planned risk or the tighter account limit",
        ...(key === "ema_trail" ? { stop: "1.2 ATR initially, then trail by 2 ATR", target: "3 ATR from each close" } : {}) };
    },
    evaluate(candles, index, context = {}) {
      const bars = windowAt(candles, index);
      const higher = intervals[context.interval || "4h"];
      if (!higher || bars.length < warmup) {
        const error = higher ? "Need 320 closed bars" : "Trial 4 supports 15m, 1h and 4h";
        return flat({ strategy: id, price: bars.at(-1)?.close ?? null, indicators: {}, error }, error);
      }
      return { ...evaluate(bars, higher, context, index), strategy: id };
    },
    managePosition,
  };
}

function emaRead(mode) {
  return (bars, higher) => {
    const read = emaBase.evaluate(bars, bars.length - 1);
    if (read.signal === "FLAT") return read;
    const sign = read.signal === "LONG" ? 1 : -1;
    if (mode === "trend") {
      const closes = aggregateClosedHtf(bars, higher);
      const trend = ema(closes, 50).at(-1);
      Object.assign(read.indicators, { higher, higherClose: closes.at(-1), higherEma: trend });
      if (closes.length < 50 || !(sign * (closes.at(-1) - trend) > 0)) return flat(read, "Higher trend unconfirmed");
    }
    if (mode === "volume") {
      const prior = bars.slice(-21, -1);
      const mean = prior.reduce((sum, b) => sum + b.volume, 0) / prior.length;
      const pulledBack = prior.slice(-3).some(b => sign * (b.close - b.open) < 0);
      read.indicators.relativeVolume = mean > 0 ? bars.at(-1).volume / mean : null;
      if (!pulledBack || !(read.indicators.relativeVolume >= 1.5)) return flat(read, "Need pullback and volume confirmation");
    }
    if (mode === "trail") read.targetHint = read.price + sign * 3 * read.indicators.atr;
    return read;
  };
}

function trail(candles, index, position) {
  const bars = windowAt(candles, index);
  const distance = atr(bars, 14);
  const long = position.direction === "LONG";
  const step = long ? distance : -distance;
  const price = bars.at(-1).close;
  const stopLoss = (long ? Math.max : Math.min)(position.stopLoss, price - 2 * step);
  return { stopLoss, target: price + 3 * step };
}

function bbOptions(mode, higher) {
  return { ...bbBase.defaultOptions, htfTimeframe: higher,
    ...(mode === "relaxed" ? { rsiOversold: 40, rsiOverbought: 60, volMult: 1 } : {}) };
}

function bbRead(mode) {
  return (bars, higher, context, index) => {
    const last = bars.length - 1;
    const options = bbOptions(mode, higher);
    const stops = context.strategyRuntime?.lastStopBarByDirection || {};
    const localStops = Object.fromEntries(Object.entries(stops).map(([side, at]) => [side, at - index + last]));
    const read = bbBase.evaluate(bars, last, { options, interval: context.interval,
      strategyRuntime: { lastStopBarByDirection: localStops } });
    if (read.error || mode === "control" || mode === "relaxed") return read;
    const v = read.indicators;
    const price = read.price;
    let long = price <= v.bbLower;
    let short = price >= v.bbUpper;
    if (mode === "reentry") {
      const before = indicatorsAt(bars, last - 1, options, context.interval);
      const prev = bars[last - 1].close;
      long = prev <= before.bbLower && price > v.bbLower && price < v.bbMid;
      short = prev >= before.bbUpper && price < v.bbUpper && price > v.bbMid;
    }
    const limit = mode === "range" ? 20 : 25;
    const side = long && !v.longCooldown ? 1 : short && !v.shortCooldown ? -1 : 0;
    if (!(v.adx < limit) || !side || !(side * (v.bbMid - price) > 0)) return flat(read, "Waiting for a range setup");
    return { ...read, signal: side > 0 ? "LONG" : "SHORT", stopHint: price - side * v.atr,
      targetHint: v.bbMid, reasons: [mode === "range" ? "Outside band with ADX below 20" : "Closed back inside band with ADX below 25"] };
  };
}

function bbExit(candles, index, position, context = {}) {
  const bars = windowAt(candles, index);
  const entryBarIndex = bars.findIndex(b => b.closeTime >= Date.parse(position.openedAt));
  return bbBase.managePosition(bars, bars.length - 1, { ...position, meta: { ...position.meta, entryBarIndex } },
    { interval: context.interval, options: bbOptions("control", intervals[context.interval || "4h"]) });
}

module.exports = [
  trial("ema_control", "EMA 01 · Control", "EMA 21 cross with EMA 100 trend, RSI and VWAP confirmation.", emaBase, emaRead("control")),
  trial("ema_trend", "EMA 02 · Higher trend", "EMA control plus the last completed higher close on the trade side of EMA 50.", emaBase, emaRead("trend")),
  trial("ema_volume", "EMA 03 · Pullback", "EMA control after an opposing bar in the prior three and volume ≥1.5× the prior 20-bar average.", emaBase, emaRead("volume")),
  trial("ema_trail", "EMA 04 · ATR trail", "EMA control entries with a tightening 2 ATR trail and a moving 3 ATR target.", emaBase, emaRead("trail"), trail),
  trial("bb_control", "BB 01 · Control", "Original band, trend, exhaustion, ADX and volume rules with a completed higher timeframe.", bbBase, bbRead("control"), bbExit),
  trial("bb_relaxed", "BB 02 · Relaxed", "Original BB rules with RSI 40/60 and volume above its 20-bar mean.", bbBase, bbRead("relaxed"), bbExit),
  trial("bb_range", "BB 03 · Range", "Fade closes outside the bands when ADX is below 20. Exit at the midpoint.", bbBase, bbRead("range"), bbExit),
  trial("bb_reentry", "BB 04 · Re-entry", "Fade the first close back inside the band before the midpoint with ADX below 25.", bbBase, bbRead("reentry"), bbExit),
];
