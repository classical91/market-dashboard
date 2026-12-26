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

// The bias engine speaks in LONG / SHORT / FLAT on the wire; the dashboards
// read it as BULLISH / BEARISH / NEUTRAL. One shared map, so a card, a
// screener row and a Telegram alert can never name the same signal
// differently. Re-exported below: callers have always read it from here.
const { BIAS_LABELS, toDirectionalBias, toLocalExtremes } = require("./screener-projections");
const { priceChanges } = require("./open-interest/classify");
const { buildMarketState } = require("./market-state");
const {
  BENCHMARK, buildExecution, buildRelativeStrength, levelChart, marketSummary,
} = require("./trade-execution");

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
  // The individual checks behind the score, read through the same projection
  // the Directional Bias page uses.
  const checks = toDirectionalBias(row);
  return {
    bias: biasLabel(row.signal),
    signal: row.signal,
    score: Number.isFinite(row.score) ? row.score : null,
    trendRegime: row.trendRegime || null,
    rsi: Number.isFinite(row.rsi) ? row.rsi : null,
    adx: Number.isFinite(row.adx) ? row.adx : null,
    emaStructure: checks.emaStructure,
    ema200: checks.ema200,
    vwap: checks.vwap,
    macd: checks.macd,
    volume: checks.volume,
    // The screener's VWAP resets daily, so on a weekly card price is only
    // compared with that one bar's own typical price.
    vwapSingleBar: interval === "1W",
  };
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
    // Dominant side's readings: z-score, volume ratio, swept level. A null
    // means the engine found no such evidence, not a zero.
    metrics: toLocalExtremes(row).metrics,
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
    widthRatio: row.pattern ? row.pattern.widthRatio ?? null : null,
    impulseReturnPct: row.pattern ? row.pattern.impulseReturnPct ?? null : null,
    volumeRatio: row.pattern ? row.pattern.volumeRatio ?? null : null,
    divergence: row.divergence ? row.divergence.type : null,
    divergenceBias: row.divergence ? row.divergence.bias : null,
    divergenceBarsAgo: row.divergence ? row.divergence.barsAgo : null,
    divergencePriceDeltaPct: row.divergence ? row.divergence.priceDeltaPct ?? null : null,
    divergenceRsiDelta: row.divergence ? row.divergence.rsiDelta ?? null : null,
  };
}

/**
 * The strongest few observations behind the numbers above, in the engines'
 * own words. Capped so a card stays readable rather than exhaustive.
 */
function buildEvidence({ directionalBias, extremes, patterns }) {
  const evidence = [];
  if (extremes.reasons && extremes.reasons.length) {
    evidence.push(...extremes.reasons.slice(0, 3));
  }
  if (patterns.divergence) {
    const age = patterns.divergenceBarsAgo;
    evidence.push(`${patterns.divergence} divergence${age != null ? ` (${age} ${age === 1 ? "bar" : "bars"} ago)` : ""}`);
  }
  if (patterns.pattern) {
    evidence.push(`${patterns.pattern}${patterns.status ? ` · ${titleCase(patterns.status)}` : ""}`);
  }
  if (directionalBias.trendRegime) {
    const regime = { TREND_UP: "EMA structure bullish", TREND_DOWN: "EMA structure bearish", MIXED: "EMA structure mixed" };
    evidence.push(regime[directionalBias.trendRegime] || directionalBias.trendRegime);
  }
  // The extremes engine and the pattern scan both report divergence, so the
  // same observation can arrive twice under slightly different wording.
  const seen = new Set();
  return evidence
    .filter((line) => {
      const key = line.toLowerCase().replace(/\s*\(.*\)$/, "").trim();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 5);
}

/**
 * The same observations sorted by the way each one leans, so the case for a
 * direction and the case against it can be read side by side. Observations
 * only: counts are not compared and no winner is named. Volume is left out
 * because it confirms whichever side is moving, and open interest appears
 * only when new positions are entering with or against price.
 */
function buildEvidenceSides({ directionalBias, extremes, patterns, openInterest }) {
  const sides = { bullish: [], bearish: [] };
  const add = (direction, line) => {
    if (sides[direction] && !sides[direction].some((seen) => seen.toLowerCase() === line.toLowerCase())) {
      sides[direction].push(line);
    }
  };
  // Same rule as classifyContext: a side whose state is NONE is not a read.
  if (!extremes.error && extremes.dominant && extremes.state && extremes.state !== "NONE") {
    for (const reason of extremes.reasons || []) add(EXTREME_DIRECTION[extremes.dominant], reason);
  }
  if (patterns.divergence) add(patterns.divergenceBias, `${patterns.divergence} divergence`);
  if (patterns.pattern) add(patterns.patternBias, `${patterns.pattern}${patterns.status ? ` · ${titleCase(patterns.status)}` : ""}`);

  const { emaStructure, ema200, vwap, macd } = directionalBias;
  if (emaStructure) add(emaStructure.toLowerCase(), `EMA 20 ${emaStructure === "BULLISH" ? "above" : "below"} EMA 50`);
  if (ema200) add(ema200 === "ABOVE" ? "bullish" : "bearish", `Price ${ema200.toLowerCase()} EMA 200`);
  if (vwap) add(vwap === "ABOVE" ? "bullish" : "bearish", `Price ${vwap.toLowerCase()} VWAP${directionalBias.vwapSingleBar ? " (this bar only)" : ""}`);
  if (macd) add(macd.toLowerCase(), `MACD ${macd.toLowerCase()}`);

  const oiState = openInterest && !openInterest.error && openInterest.state;
  if (oiState && oiState.tone === "bull") add("bullish", `${oiState.label} in open interest`);
  if (oiState && oiState.tone === "bear") add("bearish", `${oiState.label} in open interest`);
  return sides;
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
function buildOpenInterest(row, interval, positioning) {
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
    ...buildPositioning(positioning),
  };
}

/** Funding and account ratio, each null (with a reason) when no venue had it. */
function buildPositioning(positioning) {
  if (!positioning) return { funding: null, longShort: null, positioningError: null };
  const { funding, longShort, errors = [] } = positioning;
  return {
    funding: funding && Number.isFinite(funding.rate)
      ? { ratePct: Number((funding.rate * 100).toFixed(4)), source: funding.source ? funding.source.label : null }
      : null,
    longShort: longShort && (Number.isFinite(longShort.longPct) || Number.isFinite(longShort.ratio))
      ? {
        ratio: Number.isFinite(longShort.ratio) ? Number(longShort.ratio.toFixed(2)) : null,
        longPct: Number.isFinite(longShort.longPct) ? Number(longShort.longPct.toFixed(1)) : null,
        shortPct: Number.isFinite(longShort.shortPct) ? Number(longShort.shortPct.toFixed(1)) : null,
        source: longShort.source ? longShort.source.label : null,
      }
      : null,
    positioningError: errors.length ? errors.join("; ") : null,
  };
}

// An RSI move smaller than this between two closed bars is noise, not momentum.
const RSI_FLAT_DELTA = 0.5;

/**
 * How many timeframes lean the same way, using the RSI Matrix's own bands
 * (45–55 is neutral). An average hides the split this reports: 70 and 30
 * average to a calm-looking 50.
 */
function timeframeAgreement(cells) {
  const read = cells.filter((cell) => cell.value != null && cell.state);
  if (!read.length) return null;
  const bullish = read.filter((cell) => cell.state.endsWith("bullish")).length;
  const bearish = read.filter((cell) => cell.state.endsWith("bearish")).length;
  const total = read.length;
  let state = "MIXED";
  if (bullish === total) state = "ALL_BULLISH";
  else if (bearish === total) state = "ALL_BEARISH";
  else if (!bullish && !bearish) state = "NEUTRAL";
  else if (bullish && !bearish) state = "LEANS_BULLISH";
  else if (bearish && !bullish) state = "LEANS_BEARISH";
  return {
    state,
    bullish,
    bearish,
    neutral: total - bullish - bearish,
    total,
    rising: read.filter((cell) => cell.direction === "rising").length,
    falling: read.filter((cell) => cell.direction === "falling").length,
  };
}

/** RSI 14 on every timeframe the RSI Matrix has enabled, for this pair. */
function buildRsi(row) {
  if (row === undefined) return null;
  if (!row || row.error) {
    return { error: (row && row.error) || "RSI unavailable" };
  }
  const timeframes = row.timeframes || Object.keys(row.values || {});
  const cells = timeframes.map((tf) => {
    const value = row.values ? row.values[tf] ?? null : null;
    const previous = row.previous ? row.previous[tf] ?? null : null;
    const delta = value != null && previous != null ? Number((value - previous).toFixed(1)) : null;
    return {
      timeframe: tf,
      label: (row.timeframeLabels && row.timeframeLabels[tf]) || tf,
      value,
      // Change since the previous closed bar on that timeframe.
      delta,
      direction: delta == null ? null : Math.abs(delta) < RSI_FLAT_DELTA ? "flat" : delta > 0 ? "rising" : "falling",
      state: row.states ? row.states[tf] || null : null,
      error: row.errors ? row.errors[tf] || null : null,
    };
  });
  return {
    cells,
    agreement: timeframeAgreement(cells),
    average: row.average ?? null,
    averageState: row.averageState || null,
    averageAvailable: row.averageAvailable ?? null,
    averageRequired: row.averageRequired ?? null,
  };
}

function buildCard({
  item, screenerRow, patternRow, oiRow, rsiRow, positioning, candles, dayCandles, benchmarkCandles, market = null, now = Date.now(),
}) {
  const directionalBias = buildDirectionalBias(screenerRow, item.interval);
  const extremes = buildExtremes(screenerRow);
  const patterns = buildPatterns(patternRow);
  // Undefined when the engine isn't wired in at all, so the page omits the
  // section rather than reporting an outage that never happened.
  const openInterest = buildOpenInterest(oiRow, item.interval, positioning);
  const rsi = buildRsi(rsiRow);
  const context = classifyContext({ directionalBias, extremes, patterns });
  const freshness = buildFreshness({ item, screenerRow, patternRow, now });
  const execution = buildExecution({ interval: item.interval, screenerRow, candles, market, context, freshness });
  const hasLevels = Boolean(execution && execution.trigger != null);
  // One upstream failure surfaces through both the bias and the extremes
  // sections, so the card would otherwise print the same message twice.
  const errors = Array.from(new Set([
    directionalBias.error,
    extremes.error,
    patterns.error,
    openInterest && openInterest.error,
    rsi && rsi.error,
  ].filter(Boolean)));
  return {
    symbol: item.symbol,
    label: item.label || (patternRow && patternRow.label) || item.symbol,
    interval: item.interval,
    price: screenerRow && !screenerRow.error && Number.isFinite(screenerRow.price) ? screenerRow.price : null,
    // Fixed 24h window on every timeframe, from the 15m candles the open
    // interest engine already loads for this pair.
    change24hPct: Array.isArray(dayCandles) ? roundOrNull(priceChanges(dayCandles, now)["24h"]) : null,
    addedAt: item.addedAt || null,
    directionalBias,
    extremes,
    patterns,
    openInterest,
    rsi,
    evidence: buildEvidence({ directionalBias, extremes, patterns }),
    evidenceSides: buildEvidenceSides({ directionalBias, extremes, patterns, openInterest }),
    relativeStrength: buildRelativeStrength({ symbol: item.symbol, interval: item.interval, candles, benchmarkCandles }),
    execution,
    context,
    freshness,
    // A card renders on whatever came back; a dead engine is reported here
    // rather than blanking the pair.
    errors,
    // Levels are drawn on the pattern chart when there is one, and on plain
    // candles otherwise.
    chart: patternRow && patternRow.chart ? patternRow.chart : hasLevels ? levelChart(candles) : null,
  };
}

function roundOrNull(value) {
  return Number.isFinite(value) ? Number(value.toFixed(2)) : null;
}

// Prices behind the regime move slowly next to a card; the calendar is never
// cached here because its freshness and countdown are judged on every read.
const MARKET_FEEDS_TTL_MS = 2 * 60 * 1000;

class TradeContextService {
  constructor({ watchlistService, signalScreenerService, patternScannerService, openInterestService = null, rsiMatrixService = null, observationStore = null, marketDataService = null, cache = null } = {}) {
    this._watchlist = watchlistService;
    this._screener = signalScreenerService;
    this._patterns = patternScannerService;
    // Optional: a card without them keeps its original three sections.
    this._openInterest = openInterestService;
    this._rsi = rsiMatrixService;
    // Optional: the feeds behind the market regime and the news calendar.
    this._marketData = marketDataService;
    this._cache = cache;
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
   * The canonical market state (the one Overview and the Decision Engine
   * show). A feed that fails is left out and reported as missing; null only
   * when no market data service is wired in.
   */
  async _marketState() {
    if (!this._marketData) return null;
    const settle = async (load) => {
      try {
        return await load();
      } catch {
        return null;
      }
    };
    const loadFeeds = () => Promise.all([
      settle(() => this._marketData.getCryptoPrices()),
      settle(() => this._marketData.getEquities()),
      settle(() => this._marketData.getMacro()),
    ]);
    const [[crypto, equities, macro], calendar] = await Promise.all([
      this._cache ? this._cache.getOrLoad("trade-context:market-feeds", MARKET_FEEDS_TTL_MS, loadFeeds) : loadFeeds(),
      settle(() => this._marketData.getCalendar({ days: 2 })),
    ]);
    return buildMarketState({ crypto, equities, macro, calendar }, new Date());
  }

  /** Raw candles, `{ error }` on failure, undefined when the source has none to give. */
  async _candles(symbol, interval, force) {
    if (typeof this._screener.getCandles !== "function") return undefined;
    try {
      return await this._screener.getCandles(symbol, interval, { force });
    } catch (err) {
      return { error: err.message };
    }
  }

  /** The OI row, then funding and account ratio from the venue that served it. */
  async _openInterestFor(symbol, force) {
    const row = await this._openInterest.row(symbol, { force });
    if (!row || row.error || typeof this._openInterest.positioning !== "function") return { row };
    try {
      return { row, positioning: await this._openInterest.positioning(symbol, { preferredId: row.source ? row.source.id : null }) };
    } catch (err) {
      return { row, positioning: { funding: null, longShort: null, errors: [err.message] } };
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
    if (!items.length) return { items: [], cards: [], market: null };

    // One clock for the whole request, so two cards that were computed at the
    // same moment never report ages a second apart.
    const now = Date.now();
    // Started here so it loads alongside the engines rather than ahead of them.
    const marketPromise = this._marketState();
    const cards = await Promise.all(items.map(async (item) => {
      const [screener, pattern, oi, rsi, candles, dayCandles, benchmarkCandles] = await Promise.allSettled([
        // Shares one candle download with the levels and relative strength below.
        this._screener.scanToken(item.symbol, item.interval, undefined, { force, shareCandles: true }),
        this._patterns.scanToken(item.symbol, item.interval, { force }),
        this._openInterest ? this._openInterestFor(item.symbol, force) : undefined,
        this._rsi ? this._rsi.tokenRow(item.symbol) : undefined,
        this._candles(item.symbol, item.interval, force),
        this._candles(item.symbol, "15m", false),
        item.symbol === BENCHMARK ? undefined : this._candles(BENCHMARK, item.interval, force),
      ]);
      return buildCard({
        item,
        now,
        market: await marketPromise,
        candles: candles.value,
        dayCandles: dayCandles.value,
        benchmarkCandles: benchmarkCandles.value,
        positioning: oi.status === "fulfilled" && oi.value ? oi.value.positioning : undefined,
        screenerRow: screener.status === "fulfilled" ? screener.value : { error: screener.reason?.message || "Directional engine failed" },
        patternRow: pattern.status === "fulfilled" ? pattern.value : { error: pattern.reason?.message || "Pattern engine failed" },
        oiRow: !this._openInterest ? undefined : oi.status === "fulfilled" ? oi.value.row : { error: oi.reason?.message || "Open interest engine failed" },
        rsiRow: !this._rsi ? undefined : rsi.status === "fulfilled" ? rsi.value : { error: rsi.reason?.message || "RSI engine failed" },
      });
    }));

    this._attachChanges(cards, now);
    // Ranked last, because the rank reads the change state attached above.
    attachAttention(cards);

    return { items, cards, market: marketSummary(await marketPromise) };
  }
}

module.exports = {
  TradeContextService,
  buildCard,
  buildFreshness,
  classifyContext,
  buildEvidence,
  buildEvidenceSides,
  BIAS_LABELS,
};
