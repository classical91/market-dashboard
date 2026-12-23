"use strict";

const { mindsetV1: mind } = require("./mindset-v1");
const { smcV1: smc } = require("./smc-v1");
const { donchianBreakoutV1: channel } = require("./donchian-breakout-v1");
const { vwapReversionV1: vwap } = require("./vwap-reversion-v1");
const { aggregateClosedHtf } = require("./bb-mean-reversion-v4");
const { ema, rsi } = require("../../signal-screener");
const { atr } = require("../../decision-engine");
const { WINDOW_BARS } = require("./candle-strategy");

const higher = { "15m": "1h", "1h": "4h", "4h": "1D" };
const windowAt = (bars, i) => bars.slice(Math.max(0, i + 1 - WINDOW_BARS), i + 1);

function sweep(bars, sign, length) {
  const prev = bars.slice(-length - 1, -1);
  const bar = bars.at(-1);
  const edge = sign > 0 ? Math.min(...prev.map(b => b.low)) : Math.max(...prev.map(b => b.high));
  return sign > 0 ? bar.low < edge && bar.close > edge : bar.high > edge && bar.close < edge;
}

function variant(base, key, name, rule, filter, managePosition) {
  const id = "trial5_" + key;
  return {
    id, name, version: "1.0.0", status: "backtest", supportsBacktest: true,
    supportsLiveScanner: false, supportsLiveResearch: key === "don_retest",
    tradesCounterTrend: !!base.tradesCounterTrend, singlePositionPerSymbol: true,
    requiredWarmupBars: 320, supportedIntervals: Object.keys(higher), optionSchema: [], defaultOptions: {},
    shortDescription: rule, description: base.shortDescription + " " + rule,
    waitingTitle: "WAITING FOR " + name.toUpperCase(),
    describeRules() {
      return { ...base.describeRules(), purpose: name, looksFor: rule,
        ...(key === "don_trail" ? { stop: "Tighten to 2 ATR from close" } : {}),
        ...(key === "vwap_dynamic" ? { target: "Updated VWAP, exit on convergence or after 12 bars" } : {}) };
    },
    evaluate(candles, index, context = {}) {
      const bars = windowAt(candles, index);
      const bar = bars.at(-1);
      const tf = higher[context.interval || "4h"];
      const empty = { strategy: id, signal: "FLAT", price: bar?.close ?? null, error: null,
        reasons: [], indicators: {}, confidence: null, stopHint: null, targetHint: null };
      if (!tf || bars.length < 320) return { ...empty, error: "Need 320 closed 15m, 1h or 4h bars" };
      const read = base.evaluate(bars, bars.length - (key === "don_retest" ? 2 : 1));
      const sign = read.signal === "LONG" ? 1 : -1;
      if (read.signal === "FLAT") return { ...read, strategy: id, price: bar.close };
      if (!filter(bars, sign, read, tf)) return { ...empty, indicators: read.indicators, reasons: ["Unconfirmed. " + rule] };
      return { ...read, strategy: id, reasons: [...read.reasons, rule] };
    },
    managePosition,
  };
}

module.exports = [
  variant(mind, "mind_trend", "Mindset · Trend", "Require a close beyond EMA 20 and EMA 50 sloping with the trade over five bars.",
    (bars, s, { indicators: v }) => s * (bars.at(-1).close - v.ema20) > 0 &&
      s * (v.ema50 - ema(bars.map(b => b.close), 50).at(-6)) > 0),
  variant(mind, "mind_sweep", "Mindset · Sweep", "Sweep and reclaim the prior 10-bar low for longs or high for shorts.",
    (bars, s) => sweep(bars, s, 10)),
  variant(mind, "mind_higher", "Mindset · Higher trend", "Require the last completed higher close to agree with its EMA 50.",
    (bars, s, read, tf) => {
      const closes = aggregateClosedHtf(bars, tf);
      const trend = ema(closes, 50).at(-1);
      Object.assign(read.indicators, { higherClose: closes.at(-1), higherEma: trend });
      return closes.length >= 50 && s * (closes.at(-1) - trend) > 0;
    }),
  variant(smc, "smc_block", "SMC · Order block", "Retest the last opposing candle body before gap displacement and close beyond it.",
    (bars, s, { indicators: v }) => {
      const end = bars.length - 1 - v.fvgAge;
      const block = bars.slice(end - 6, end).reverse().find(b => s * (b.close - b.open) < 0);
      const b = bars.at(-1);
      return block && (s > 0 ? b.low <= block.open && b.close > block.open : b.high >= block.open && b.close < block.open);
    }),
  variant(smc, "smc_grab", "SMC · Liquidity grab", "Require a five-bar sweep and reclaim on the gap retest.",
    (bars, s) => sweep(bars, s, 5)),
  variant(smc, "smc_displacement", "SMC · Displacement", "Require the gap impulse range to exceed 1.8 ATR.",
    (bars, s, { indicators: v }) => {
      const impulse = bars.at(-1 - v.fvgAge);
      return impulse.high - impulse.low > 1.8 * v.atr;
    }),
  variant(channel, "don_volume", "Donchian · Volume", "Require volume of at least 1.5 times the previous 20-bar mean.",
    bars => {
      const mean = bars.slice(-21, -1).reduce((n, b) => n + b.volume, 0) / 20;
      return mean > 0 && bars.at(-1).volume >= 1.5 * mean;
    }),
  variant(channel, "don_retest", "Donchian · Retest", "Enter on the next bar only if it touches the broken edge and holds beyond it.",
    (bars, s, read) => {
      const bar = bars.at(-1);
      const edge = s > 0 ? read.indicators.channelHigh : read.indicators.channelLow;
      const a = atr(bars, 14);
      read.indicators.atr = a;
      read.price = bar.close;
      read.stopHint = bar.close - s * 2 * a;
      read.targetHint = bar.close + s * 6 * a;
      return s * (bar.close - edge) > 0 && (s > 0 ? bar.low <= edge : bar.high >= edge);
    }),
  variant(channel, "don_trail", "Donchian · ATR trail", "Tighten the protective stop to two ATR behind each close.",
    () => true, (candles, i, pos) => {
      const bars = windowAt(candles, i);
      const long = pos.direction === "LONG";
      const next = bars.at(-1).close + (long ? -2 : 2) * atr(bars, 14);
      return { stopLoss: (long ? Math.max : Math.min)(pos.stopLoss, next) };
    }),
  variant(vwap, "vwap_range", "VWAP · Range", "Require ADX below 17 before fading the stretch.",
    (bars, s, read) => read.indicators.adx < 17),
  variant(vwap, "vwap_exhaustion", "VWAP · Exhaustion", "Require RSI 14 below 35 for longs or above 65 for shorts.",
    (bars, s) => s * (rsi(bars.map(b => b.close), 14).at(-1) - 50) < -15),
  variant(vwap, "vwap_dynamic", "VWAP · Dynamic exit", "Follow the updated VWAP and exit on convergence or after 12 bars.",
    () => true, (candles, i, pos) => {
      const bars = windowAt(candles, i);
      const target = vwap.evaluate(bars, bars.length - 1).indicators.vwap;
      const held = bars.filter(b => b.closeTime > Date.parse(pos.openedAt)).length;
      if (held >= 12) return { closeAtMarket: true, closeReason: "TIME_STOP" };
      if (!Number.isFinite(target)) return null;
      const reached = (pos.direction === "LONG" ? 1 : -1) * (bars.at(-1).close - target) >= 0;
      return reached ? { closeAtMarket: true, closeReason: "VWAP_REACHED" } : { target };
    }),
];
