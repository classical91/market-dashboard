"use strict";

// The Active Trades card's "is this tradeable, and where?" layer.
//
// No level is invented here: trigger, invalidation, target, R:R and ATR are
// the Decision Engine's buildPlan, run on the card's OWN timeframe with the
// candles the screener already caches. This module only adds what a tracked
// pair needs on top: where price stands against those levels right now, and
// which cautions apply.
//
// The output describes levels, never an order. "CLEAR" means none of the
// fixed checks objected; it is not a claim that the trade is good.

const { buildPlan } = require("./decision-engine");
const { dropUnclosedCandle } = require("./signal-screener");

const BENCHMARK = "BTCUSDT";
// Same lookback as buildPlan's swing window, so "relative strength" and "the
// levels" describe the same stretch of chart.
const LEVEL_BARS = 20;
const STRENGTH_BARS = LEVEL_BARS;
// Differences smaller than this (percentage points) read as "in line".
const STRENGTH_FLAT_PP = 0.1;
const CHART_BARS = 60;

function round2(value) {
  return Number(value.toFixed(2));
}

function pctOf(part, whole) {
  return whole > 0 ? round2((part / whole) * 100) : null;
}

/**
 * Where live price stands against the plan's levels.
 *
 * The invalidation level only applies once the trigger has been hit. In a wide
 * range it is an ATR stop sitting INSIDE the range, where price routinely waits
 * before any trigger, so being beyond it is still an ordinary wait. What voids
 * a setup before its trigger is breaking the far edge of the range.
 */
function priceStatus(plan, candles) {
  const { price, trigger, target } = plan;
  const long = plan.signal === "LONG";
  const range = dropUnclosedCandle(candles).slice(-LEVEL_BARS);
  const farEdge = long ? Math.min(...range.map((c) => c.low)) : Math.max(...range.map((c) => c.high));
  if (![price, trigger, farEdge].every(Number.isFinite)) return "UNKNOWN";
  const side = long ? 1 : -1;
  if ((price - farEdge) * side < 0) return "RANGE_BROKEN";
  // A plan can have no target: see buildPlan.
  if (target != null && (price - target) * side >= 0) return "TARGET_REACHED";
  if ((price - trigger) * side >= 0) return "TRIGGERED";
  return "WAITING";
}

/**
 * Execution section for one card, or `undefined` input → null when no candle
 * source is wired in (the page then omits the section).
 */
function buildExecution({ interval, screenerRow, candles, market, context, freshness }) {
  if (candles === undefined) return null;
  if (!screenerRow || screenerRow.error) return { state: "UNAVAILABLE", interval, error: "No directional bias to plan from" };
  if (candles && candles.error) return { state: "UNAVAILABLE", interval, error: candles.error };
  if (screenerRow.signal !== "LONG" && screenerRow.signal !== "SHORT") {
    return { state: "NO_PLAN", interval, reason: "Bias is neutral, so there is no direction to set levels for." };
  }

  // A regime scored off placeholder feeds must neither block nor clear a
  // plan, so it is withheld from the engine and reported as unchecked.
  const regimeUsable = Boolean(market && !market.dataQuality.degraded);
  const plan = buildPlan({
    symbol: screenerRow.symbol,
    signal: screenerRow.signal,
    candles,
    price: screenerRow.price,
    lookback: LEVEL_BARS,
    regime: regimeUsable ? market.regime : null,
    newsRisk: market ? market.newsRisk : { level: "unknown", available: false },
  });
  if (!plan || plan.error) {
    return { state: "UNAVAILABLE", interval, error: (plan && plan.error) || "Levels unavailable" };
  }

  const cautions = plan.doNotTrade.slice();
  if (!regimeUsable) cautions.push("Market regime not checked: live inputs are missing");
  if (context && context.state === "CONFLICT") cautions.push("A confirmed or confirming extreme points against this direction");
  if (freshness && freshness.state === "STALE") cautions.push("Card data is stale, so these levels may be out of date");

  const risk = Math.abs(plan.trigger - plan.invalidation);
  return {
    state: cautions.length ? "CAUTION" : "CLEAR",
    interval,
    direction: plan.signal === "LONG" ? "BULLISH" : "BEARISH",
    priceStatus: priceStatus(plan, candles),
    price: plan.price,
    trigger: plan.trigger,
    invalidation: plan.invalidation,
    target: plan.target,
    riskReward: plan.riskReward,
    // Signed distance price still has to travel to the trigger.
    triggerDistancePct: pctOf(plan.trigger - plan.price, plan.price),
    riskPct: pctOf(risk, plan.trigger),
    atr: plan.atr,
    // The engine's Low/Medium/High label uses fixed ATR% cut-offs that do not
    // scale with timeframe (every weekly card would read High), so the card
    // carries the raw percentage and the stop measured in ATRs instead.
    atrPercent: plan.atrPercent,
    stopAtr: plan.atr > 0 ? round2(risk / plan.atr) : null,
    cautions,
  };
}

/**
 * Performance against BTC over the last closed candle and the last 20, in
 * percentage points. Candles are matched by open time, so a gap in either
 * feed yields null rather than a comparison of two different periods.
 * Returns null for BTC itself.
 */
function buildRelativeStrength({ symbol, interval, candles, benchmarkCandles }) {
  if (symbol === BENCHMARK || candles === undefined || benchmarkCandles === undefined) return null;
  const failed = [candles, benchmarkCandles].find((series) => !series || series.error);
  if (failed !== undefined) return { error: (failed && failed.error) || "Candles unavailable" };

  const token = dropUnclosedCandle(candles);
  const btcByOpen = new Map(benchmarkCandles.map((c) => [c.openTime, c.close]));
  const compare = (bars) => {
    const end = token[token.length - 1];
    const start = token[token.length - 1 - bars];
    if (!end || !start) return null;
    const btcEnd = btcByOpen.get(end.openTime);
    const btcStart = btcByOpen.get(start.openTime);
    if (!(start.close > 0) || !(btcStart > 0) || btcEnd == null) return null;
    const tokenPct = (end.close / start.close - 1) * 100;
    const btcPct = (btcEnd / btcStart - 1) * 100;
    return { bars, tokenPct: round2(tokenPct), btcPct: round2(btcPct), diffPp: round2(tokenPct - btcPct) };
  };

  const last = compare(1);
  const window = compare(STRENGTH_BARS);
  const lead = window || last;
  if (!lead) return { error: "Not enough matching candle history against BTC" };
  return {
    benchmark: "BTC",
    interval,
    state: Math.abs(lead.diffPp) < STRENGTH_FLAT_PP ? "IN_LINE" : lead.diffPp > 0 ? "STRONGER" : "WEAKER",
    last,
    window,
  };
}

/** Plain candles for a card with levels but no pattern/divergence chart. */
function levelChart(candles) {
  if (!Array.isArray(candles)) return null;
  const recent = dropUnclosedCandle(candles).slice(-CHART_BARS);
  return recent.length
    ? { candles: recent.map((c) => [c.openTime, c.open, c.high, c.low, c.close]), pattern: null, divergence: null }
    : null;
}

/** The page-level macro line: canonical regime plus the next high-impact release. */
function marketSummary(market) {
  if (!market) return null;
  const { regime, newsRisk, dataQuality } = market;
  const next = newsRisk.nextHighImpact;
  return {
    regime: {
      label: regime.label,
      score: regime.score,
      volatility: regime.volatility,
      modifiers: regime.modifiers,
      summary: regime.summary,
      degraded: dataQuality.degraded,
      fallbackInputs: dataQuality.fallbackInputs,
    },
    news: {
      level: newsRisk.level,
      available: newsRisk.available !== false,
      reason: newsRisk.reason,
      // Only an exact published instant may be counted down to.
      next: next ? { title: next.title, at: next.precision === "exact" ? next.at : null } : null,
    },
  };
}

module.exports = {
  BENCHMARK,
  STRENGTH_BARS,
  buildExecution,
  buildRelativeStrength,
  levelChart,
  marketSummary,
};
