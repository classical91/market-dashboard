"use strict";

// One tracked pair -> one card of evidence, assembled from the engines that
// already exist. This service computes no indicators of its own: the
// directional bias and the local extremes come from SignalScreenerService,
// the pattern and divergence from PatternScannerService, and both are read
// through their per-symbol scanToken methods so a three-pair watchlist costs
// three pairs of cached lookups rather than two full 25-symbol universe scans.
//
// It deliberately does not produce a combined score. Direction, location and
// structure answer different questions, and averaging them into one number
// would rebuild exactly the ambiguity the screener's bias rename removed. The
// only thing added on top is a context state — whether the engines currently
// agree — and that state never becomes an instruction to buy or sell.

const { assessFreshness } = require("./data-freshness");
const { observeCard, advanceRecord, pairKey } = require("./trade-observations");
const { attachAttention } = require("./trade-attention");
const { dropUnclosedCandle } = require("./signal-screener");
// The pure level maths only. DecisionEngineService.getDecision() falls back to
// 4h for intervals it does not serve (15m, 1W), so a card must never read its
// plan from there: it would show levels from a timeframe it is not on.
const { buildPlan, atr } = require("./decision-engine");

// The bias engine speaks in LONG / SHORT / FLAT on the wire; the dashboards
// read it as BULLISH / BEARISH / NEUTRAL. One shared map, so a card, a
// screener row and a Telegram alert can never name the same signal
// differently. Re-exported below: callers have always read it from here.
const { BIAS_LABELS } = require("./screener-projections");

// Which direction each piece of evidence leans, so disagreement can be
// detected without any of them being treated as a trade signal.
const BIAS_DIRECTION = { LONG: "bullish", SHORT: "bearish", FLAT: null };
// A local bottom is exhaustion of a down-move (leans bullish); a local top is
// exhaustion of an up-move (leans bearish).
const EXTREME_DIRECTION = { bottom: "bullish", top: "bearish" };

// Only these extreme states are strong enough for a disagreement to read as a
// hard CONFLICT; the weaker ones make a card MIXED instead.
const STRONG_EXTREME_STATES = new Set(["CONFIRMED", "CONFIRMING"]);

function biasLabel(signal) {
  return BIAS_LABELS[signal] || "NEUTRAL";
}

function titleCase(value) {
  const text = String(value || "");
  return text ? text[0].toUpperCase() + text.slice(1) : text;
}

/**
 * Directional bias from the screener row, or an error placeholder. The score
 * is passed through untouched — it is the screener's own confluence count.
 */
function buildDirectionalBias(row, interval) {
  if (!row || row.error) {
    return { bias: null, score: null, trendRegime: null, error: (row && row.error) || "Directional bias unavailable" };
  }
  return {
    bias: biasLabel(row.signal),
    signal: row.signal,
    score: Number.isFinite(row.score) ? row.score : null,
    trendRegime: row.trendRegime || null,
    rsi: Number.isFinite(row.rsi) ? row.rsi : null,
    adx: Number.isFinite(row.adx) ? row.adx : null,
    checks: buildBiasChecks(row.indicators, interval),
  };
}

/**
 * The six checks behind the bias score, as the screener recorded them. Volume
 * is the odd one out: the screener credits it to both sides, so it confirms
 * participation without leaning either way.
 */
function buildBiasChecks(indicators, interval) {
  if (!indicators) return [];
  const lean = (value) => (value == null ? null : value ? "bullish" : "bearish");
  const rsi = Number.isFinite(indicators.rsi) ? indicators.rsi : null;
  return [
    { key: "ema20_50", label: "EMA 20/50", direction: lean(indicators.ema20AboveEma50), detail: indicators.ema20AboveEma50 ? "20 above 50" : "20 below 50" },
    { key: "ema200", label: "EMA 200", direction: lean(indicators.priceAboveEma200), detail: indicators.priceAboveEma200 ? "price above" : "price below" },
    {
      key: "vwap",
      label: "VWAP",
      direction: lean(indicators.aboveVwap),
      // The screener's VWAP resets daily, so a weekly bar is only ever
      // compared with its own typical price.
      detail: (indicators.aboveVwap ? "price above" : "price below") + (interval === "1W" ? " (this bar only)" : ""),
    },
    { key: "macd", label: "MACD", direction: lean(indicators.macdBullish), detail: indicators.macdBullish ? "above signal" : "below signal" },
    { key: "rsi", label: "RSI 50", direction: rsi == null || rsi === 50 ? null : lean(rsi > 50), detail: rsi == null ? "no reading" : `RSI ${rsi}` },
    { key: "volume", label: "Volume", direction: null, confirmed: Boolean(indicators.volumeAboveAverage), detail: indicators.volumeAboveAverage ? "above average" : "below average" },
  ];
}

/**
 * Bottom and top stay separate, exactly as the engine reports them: this is
 * the one place a reader can see that a stretched top and a bullish bias are
 * both true at once.
 */
function buildExtremes(row) {
  const extreme = row && !row.error ? row.extreme : null;
  if (!extreme || extreme.error) {
    return {
      bottomScore: null,
      topScore: null,
      dominant: null,
      state: null,
      error: (extreme && extreme.error) || (row && row.error) || "Local extremes unavailable",
    };
  }
  const dominantSide = extreme.dominant ? extreme[extreme.dominant] : null;
  return {
    bottomScore: extreme.bottom ? extreme.bottom.score : null,
    topScore: extreme.top ? extreme.top.score : null,
    dominant: extreme.dominant || null,
    state: extreme.state || "NONE",
    setupType: (extreme.context && extreme.context.setupType) || null,
    trend: (extreme.context && extreme.context.trend) || null,
    reasons: dominantSide && Array.isArray(dominantSide.reasons)
      ? dominantSide.reasons.map((reason) => reason.label)
      : [],
  };
}

function buildPatterns(row) {
  if (!row || row.error) {
    return { pattern: null, status: null, divergence: null, error: (row && row.error) || "Pattern scan unavailable" };
  }
  return {
    pattern: row.pattern ? row.pattern.pattern : null,
    patternBias: row.pattern ? row.pattern.bias : null,
    patternScore: row.pattern ? row.pattern.score : null,
    status: row.pattern ? row.pattern.status : null,
    divergence: row.divergence ? row.divergence.type : null,
    divergenceBias: row.divergence ? row.divergence.bias : null,
    divergenceBarsAgo: row.divergence ? row.divergence.barsAgo : null,
  };
}

/**
 * The strongest few observations behind the numbers above, in the engines'
 * own words, each with the way it leans (null when it leans neither way).
 * Capped so a card stays readable rather than exhaustive.
 */
function collectEvidence({ directionalBias, extremes, patterns }) {
  const evidence = [];
  const add = (text, direction) => evidence.push({ text, direction: direction || null });
  if (extremes.reasons && extremes.reasons.length) {
    // Same rule as classifyContext: a side with state NONE is not a read.
    const direction = extremes.state && extremes.state !== "NONE" ? EXTREME_DIRECTION[extremes.dominant] : null;
    extremes.reasons.slice(0, 3).forEach((reason) => add(reason, direction));
  }
  if (patterns.divergence) {
    const age = patterns.divergenceBarsAgo;
    add(`${patterns.divergence} divergence${age != null ? ` (${age} ${age === 1 ? "bar" : "bars"} ago)` : ""}`, patterns.divergenceBias);
  }
  if (patterns.pattern) {
    add(`${patterns.pattern}${patterns.status ? ` · ${titleCase(patterns.status)}` : ""}`, patterns.patternBias);
  }
  if (directionalBias.trendRegime) {
    const regime = { TREND_UP: "EMA structure bullish", TREND_DOWN: "EMA structure bearish", MIXED: "EMA structure mixed" };
    const direction = { TREND_UP: "bullish", TREND_DOWN: "bearish" }[directionalBias.trendRegime];
    add(regime[directionalBias.trendRegime] || directionalBias.trendRegime, direction);
  }
  // The extremes engine and the pattern scan both report divergence, so the
  // same observation can arrive twice under slightly different wording.
  const seen = new Set();
  return evidence
    .filter(({ text }) => {
      const key = text.toLowerCase().replace(/\s*\(.*\)$/, "").trim();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 5);
}

function buildEvidence(sections) {
  return collectEvidence(sections).map(({ text }) => text);
}

/**
 * The same evidence split for and against the directional bias. With no bias
 * to argue with, "supporting" would mean nothing, so `reference` is null and
 * the split is plainly bullish / bearish.
 */
function splitEvidence(sections) {
  const items = collectEvidence(sections);
  const pick = (direction) => items.filter((item) => item.direction === direction).map((item) => item.text);
  const bullish = pick("bullish");
  const bearish = pick("bearish");
  const reference = BIAS_DIRECTION[sections.directionalBias.signal] || null;
  return {
    reference,
    bullish,
    bearish,
    supporting: reference ? (reference === "bullish" ? bullish : bearish) : [],
    opposing: reference ? (reference === "bullish" ? bearish : bullish) : [],
    neutral: pick(null),
  };
}

// Closed candles that define the range the levels are drawn from.
const LEVEL_LOOKBACK = 20;

/**
 * Where the bias would be proven, where it would be wrong, and what sits
 * between: the Decision Engine's level maths over this card's own candles, so
 * every timeframe the watchlist accepts gets levels from that timeframe.
 *
 * Levels, not a verdict. buildPlan's `tradeable` flag is left out on purpose:
 * it is only meaningful with the regime and calendar inputs, which this card
 * does not have, and without them it would read as an all-clear.
 */
function buildExecution({ screenerRow, candles }) {
  if (candles === undefined) return null;
  if (!screenerRow || screenerRow.error) return { state: "NO_BIAS", note: "No levels: the directional bias is unavailable." };
  if (!candles || candles.error || !Array.isArray(candles)) {
    return { state: "UNAVAILABLE", error: (candles && candles.error) || "Candles unavailable for levels" };
  }

  const closed = dropUnclosedCandle(candles);
  const last = closed[closed.length - 1];
  const price = Number.isFinite(screenerRow.price) ? screenerRow.price : last ? last.close : null;
  const direction = BIAS_DIRECTION[screenerRow.signal] || null;
  if (!direction) {
    const atrValue = atr(closed);
    return {
      state: "NO_BIAS",
      note: "No levels: the directional bias is neutral, so there is no side to plan.",
      atrPercent: atrValue != null && price > 0 ? Number(((atrValue / price) * 100).toFixed(2)) : null,
    };
  }

  const plan = buildPlan({ symbol: screenerRow.symbol, signal: screenerRow.signal, candles: closed, price, lookback: LEVEL_LOOKBACK });
  if (plan.error) return { state: "UNAVAILABLE", error: plan.error };
  if (plan.riskReward == null) return { state: "UNAVAILABLE", error: "No price range to set levels from" };

  // Signed so that "further along the bias" is positive on either side.
  const sign = direction === "bullish" ? 1 : -1;
  const reached = (level) => (price - level) * sign >= 0;
  // An ATR stop sits inside the range and only matters once the trigger has
  // been hit, so price resting beyond it is still an ordinary wait. What voids
  // a setup before its trigger is breaking the far edge of the range.
  const range = closed.slice(-LEVEL_LOOKBACK);
  const farEdge = direction === "bullish" ? Math.min(...range.map((c) => c.low)) : Math.max(...range.map((c) => c.high));
  const state = !reached(farEdge) ? "RANGE_BROKEN"
    : reached(plan.target) ? "TARGET_REACHED"
      : reached(plan.trigger) ? "TRIGGERED"
        : "WAITING";
  return {
    state,
    direction,
    trigger: plan.trigger,
    invalidation: plan.invalidation,
    target: plan.target,
    riskReward: plan.riskReward,
    riskPercent: Number(((Math.abs(plan.trigger - plan.invalidation) / plan.trigger) * 100).toFixed(2)),
    distanceToTriggerPercent: Number((((plan.trigger - price) / price) * 100).toFixed(2)),
    atr: plan.atr,
    atrPercent: plan.atrPercent,
    candleCloseTime: last.closeTime || null,
  };
}

/**
 * Whether the engines currently agree — never what to do about it.
 *
 * QUIET    no engine has a directional read
 * PARTIAL  an engine is down and too little is left to compare
 * ALIGNED  every read present points the same way
 * MIXED    reads disagree, but only weakly (a candidate extreme, a pattern or
 *          a divergence against the bias)
 * CONFLICT a confirmed or confirming extreme points against a directional bias
 *
 * An engine that is silent and an engine that is broken are not the same
 * thing: a quiet pattern scan genuinely means "nothing reads the other way",
 * while a failed one means nobody looked. Claiming ALIGNED off a single
 * surviving read would turn an outage into false agreement.
 */
function classifyContext({ directionalBias, extremes, patterns }) {
  const unavailable = [];
  if (directionalBias.error) unavailable.push("directional bias");
  if (extremes.error) unavailable.push("local extremes");
  if (patterns.error) unavailable.push("the pattern scan");
  const opinions = [];
  const biasDirection = directionalBias.bias ? BIAS_DIRECTION[directionalBias.signal] : null;
  if (biasDirection) opinions.push({ source: "bias", engine: "directional bias", direction: biasDirection });

  const extremeDirection = extremes.dominant ? EXTREME_DIRECTION[extremes.dominant] : null;
  const extremeIsStrong = STRONG_EXTREME_STATES.has(extremes.state);
  if (extremeDirection && extremes.state && extremes.state !== "NONE") {
    opinions.push({ source: "extreme", engine: "local extremes", direction: extremeDirection, strong: extremeIsStrong });
  }
  // A pattern and a divergence both come from the pattern scan, so they are
  // two observations from one engine, not two independent confirmations.
  if (patterns.patternBias) opinions.push({ source: "pattern", engine: "the pattern scan", direction: patterns.patternBias });
  if (patterns.divergenceBias) opinions.push({ source: "divergence", engine: "the pattern scan", direction: patterns.divergenceBias });

  if (!opinions.length) {
    return {
      state: unavailable.length ? "PARTIAL" : "QUIET",
      summary: unavailable.length
        ? `Nothing to compare — ${unavailable.join(" and ")} unavailable.`
        : "No directional read on any engine right now.",
    };
  }

  // One engine left standing because the others broke is not agreement, no
  // matter how many observations that single engine reports.
  const enginesWithRead = new Set(opinions.map((o) => o.engine));
  if (unavailable.length && enginesWithRead.size < 2) {
    const directions = Array.from(new Set(opinions.map((o) => o.direction))).join(" and ");
    return {
      state: "PARTIAL",
      summary: `Only ${opinions[0].engine} has a read (${directions}) — ${unavailable.join(" and ")} unavailable.`,
    };
  }

  const bullish = opinions.filter((o) => o.direction === "bullish");
  const bearish = opinions.filter((o) => o.direction === "bearish");

  if (!bullish.length || !bearish.length) {
    const side = bullish.length ? "bullish" : "bearish";
    return {
      state: "ALIGNED",
      summary: `${titleCase(side)} across ${opinions.map((o) => o.source).join(", ")} — nothing currently reads the other way.`,
    };
  }

  // A confirmed or confirming extreme against the bias is the disagreement
  // worth stopping for: price is stretched and has begun to turn, inside a
  // trend still pointing the other way.
  const hardExtreme = opinions.find((o) => o.source === "extreme" && o.strong);
  const conflicting = hardExtreme && biasDirection && hardExtreme.direction !== biasDirection;
  const counter = (hardExtreme && hardExtreme.direction === "bullish" ? bullish : bearish)
    .concat([])
    .map((o) => o.source);

  if (conflicting) {
    return {
      state: "CONFLICT",
      summary: `${titleCase(biasDirection)} directional structure, but a ${extremes.dominant}-side extreme is ${String(extremes.state).toLowerCase()}${counter.length > 1 ? ` (${counter.join(", ")})` : ""}.`,
    };
  }

  return {
    state: "MIXED",
    summary: `${bullish.map((o) => o.source).join(", ")} lean bullish while ${bearish.map((o) => o.source).join(", ")} lean bearish.`,
  };
}

/**
 * How current the evidence on this card is, per engine.
 *
 * The bias and the extremes are two readings of one screener row, so they
 * share one clock; the pattern scan keeps its own. Freshness is reported
 * beside the context state and never folded into it — whether the engines
 * agree and whether they are looking at current data are separate questions,
 * and a stale ALIGNED card must not read as a weaker ALIGNED.
 */
function buildFreshness({ item, screenerRow, patternRow, now }) {
  return assessFreshness({
    interval: item.interval,
    sources: [
      {
        key: "screener",
        label: "Bias & extremes",
        candleCloseTime: screenerRow ? screenerRow.candleCloseTime : null,
        computedAt: screenerRow ? screenerRow.computedAt : null,
        error: !screenerRow || Boolean(screenerRow.error),
      },
      {
        key: "patterns",
        label: "Pattern scan",
        candleCloseTime: patternRow ? patternRow.candleCloseTime : null,
        computedAt: patternRow ? patternRow.scannedAt : null,
        error: !patternRow || Boolean(patternRow.error),
      },
    ],
  }, now);
}

// The OI horizon that matches a card's timeframe. Daily and weekly cards read
// the longest horizon the OI engine computes (24h) rather than none.
const OI_HORIZON_FOR_INTERVAL = { "15m": "15m", "1h": "1h", "4h": "4h", "1D": "24h", "1W": "24h" };

/**
 * Perp positioning from the Open Interest engine, passed through in its own
 * terms. Kept out of classifyContext on purpose: OI says whether positions
 * are opening or closing, not which way the market leans, and folding it in
 * would change what ALIGNED / CONFLICT mean on every existing card.
 */
function buildOpenInterest(row, interval) {
  if (row === undefined) return null;
  if (!row || row.error) {
    return { error: (row && row.error) || "Open interest unavailable" };
  }
  const horizon = OI_HORIZON_FOR_INTERVAL[interval] || "4h";
  const states = row.states || {};
  return {
    horizon,
    state: states[horizon] || null,
    oiChangePct: row.oiChange ? row.oiChange[horizon] ?? null : null,
    priceChangePct: row.priceChange ? row.priceChange[horizon] ?? null : null,
    horizons: Object.keys(states).map((key) => ({ key, state: states[key].state, label: states[key].label, tone: states[key].tone })),
    oiUsd: Number.isFinite(row.oiUsd) ? row.oiUsd : null,
    oiUsdBasis: row.oiUsdBasis || null,
    spike: row.spike && row.spike.isSpike ? { direction: row.spike.direction, changePct: row.spike.changePct, zScore: row.spike.zScore } : null,
    source: row.source ? row.source.label : null,
    freshness: row.freshness || null,
  };
}

/** RSI 14 on every timeframe the RSI Matrix has enabled, for this pair. */
function buildRsi(row) {
  if (row === undefined) return null;
  if (!row || row.error) {
    return { error: (row && row.error) || "RSI unavailable" };
  }
  const timeframes = row.timeframes || Object.keys(row.values || {});
  return {
    cells: timeframes.map((tf) => ({
      timeframe: tf,
      label: (row.timeframeLabels && row.timeframeLabels[tf]) || tf,
      value: row.values ? row.values[tf] ?? null : null,
      state: row.states ? row.states[tf] || null : null,
      error: row.errors ? row.errors[tf] || null : null,
    })),
    average: row.average ?? null,
    averageState: row.averageState || null,
    averageAvailable: row.averageAvailable ?? null,
    averageRequired: row.averageRequired ?? null,
  };
}

function buildCard({ item, screenerRow, patternRow, oiRow, rsiRow, candles, now = Date.now() }) {
  const directionalBias = buildDirectionalBias(screenerRow, item.interval);
  const extremes = buildExtremes(screenerRow);
  const patterns = buildPatterns(patternRow);
  // Undefined when the engine isn't wired in at all, so the page omits the
  // section rather than reporting an outage that never happened.
  const openInterest = buildOpenInterest(oiRow, item.interval);
  const rsi = buildRsi(rsiRow);
  const execution = buildExecution({ screenerRow, candles });
  // One upstream failure surfaces through both the bias and the extremes
  // sections, so the card would otherwise print the same message twice.
  const errors = Array.from(new Set([
    directionalBias.error,
    extremes.error,
    patterns.error,
    openInterest && openInterest.error,
    rsi && rsi.error,
    execution && execution.error,
  ].filter(Boolean)));
  return {
    symbol: item.symbol,
    label: item.label || (patternRow && patternRow.label) || item.symbol,
    interval: item.interval,
    price: screenerRow && !screenerRow.error && Number.isFinite(screenerRow.price) ? screenerRow.price : null,
    addedAt: item.addedAt || null,
    directionalBias,
    extremes,
    patterns,
    openInterest,
    rsi,
    evidence: buildEvidence({ directionalBias, extremes, patterns }),
    evidenceSides: splitEvidence({ directionalBias, extremes, patterns }),
    execution,
    context: classifyContext({ directionalBias, extremes, patterns }),
    freshness: buildFreshness({ item, screenerRow, patternRow, now }),
    // A card renders on whatever came back; a dead engine is reported here
    // rather than blanking the pair.
    errors,
    chart: patternRow && patternRow.chart ? patternRow.chart : null,
  };
}

class TradeContextService {
  constructor({ watchlistService, signalScreenerService, patternScannerService, openInterestService = null, rsiMatrixService = null, observationStore = null } = {}) {
    this._watchlist = watchlistService;
    this._screener = signalScreenerService;
    this._patterns = patternScannerService;
    // Optional: a card without them keeps its original three sections.
    this._openInterest = openInterestService;
    this._rsi = rsiMatrixService;
    // Optional too: without it the cards simply carry no change section.
    this._observations = observationStore;
  }

  /**
   * Attaches "what changed since the last closed candle" to each card.
   *
   * Deliberately failure-tolerant in one direction only: an unreadable store
   * costs the change section and nothing else, because a page full of current
   * market context is worth more than the transitions layered on top of it. It
   * does not write in that case — overwriting an unreadable file with a fresh
   * baseline would turn a recoverable read error into lost history.
   */
  _attachChanges(cards, now) {
    if (!this._observations) return;

    let pairs;
    try {
      pairs = this._observations.read();
    } catch (err) {
      const message = err.statusCode === 503 ? "Change history unavailable" : err.message;
      for (const card of cards) card.changes = { state: "UNAVAILABLE", lines: [], since: null, error: message };
      return;
    }

    const next = {};
    let dirty = false;
    for (const card of cards) {
      const key = pairKey(card.symbol, card.interval);
      const result = advanceRecord(pairs[key] || null, observeCard(card), now);
      next[key] = result.record;
      card.changes = { ...result.changes, error: null };
      if (result.dirty) dirty = true;
    }
    // Untracking a pair drops its history: re-starring it is a new pair to
    // watch, not a resumption of one the reader stopped following.
    if (!dirty) dirty = Object.keys(pairs).some((key) => !(key in next));
    if (dirty) {
      try {
        this._observations.write(next);
      } catch (err) {
        // A busy store means another request is mid-write; the cards are
        // already correct for this read, so report nothing and move on.
        if (err.statusCode !== 503) throw err;
      }
    }
  }

  /**
   * One card per watchlist entry, each on that entry's own timeframe. Both
   * engines are asked per symbol so nothing scans the full universe, and a
   * rejection from either one degrades that section of the card instead of
   * failing the request.
   */
  async list({ force = false } = {}) {
    const items = this._watchlist.list();
    if (!items.length) return { items: [], cards: [] };

    // One clock for the whole request, so two cards that were computed at the
    // same moment never report ages a second apart.
    const now = Date.now();
    const hasCandles = typeof this._screener.getCandles === "function";
    const cards = await Promise.all(items.map(async (item) => {
      const [screener, pattern, oi, rsi, candles] = await Promise.allSettled([
        this._screener.scanToken(item.symbol, item.interval, undefined, { force }),
        this._patterns.scanToken(item.symbol, item.interval, { force }),
        this._openInterest ? this._openInterest.row(item.symbol, { force }) : undefined,
        this._rsi ? this._rsi.tokenRow(item.symbol) : undefined,
        hasCandles ? this._screener.getCandles(item.symbol, item.interval, { force }) : undefined,
      ]);
      return buildCard({
        item,
        now,
        screenerRow: screener.status === "fulfilled" ? screener.value : { error: screener.reason?.message || "Directional engine failed" },
        patternRow: pattern.status === "fulfilled" ? pattern.value : { error: pattern.reason?.message || "Pattern engine failed" },
        oiRow: !this._openInterest ? undefined : oi.status === "fulfilled" ? oi.value : { error: oi.reason?.message || "Open interest engine failed" },
        rsiRow: !this._rsi ? undefined : rsi.status === "fulfilled" ? rsi.value : { error: rsi.reason?.message || "RSI engine failed" },
        candles: !hasCandles ? undefined : candles.status === "fulfilled" ? candles.value : { error: candles.reason?.message || "Candles unavailable for levels" },
      });
    }));

    this._attachChanges(cards, now);
    // Ranked last, because the rank reads the change state attached above.
    attachAttention(cards);

    return { items, cards };
  }
}

module.exports = {
  TradeContextService,
  buildCard,
  buildFreshness,
  classifyContext,
  buildEvidence,
  splitEvidence,
  buildExecution,
  BIAS_LABELS,
};
