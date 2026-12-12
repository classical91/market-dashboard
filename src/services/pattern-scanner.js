// Geometric (non-ML) chart-pattern scanner: pulls OHLCV candles from
// Binance's public REST API (free, no key) and detects bull/bear flags and
// rising/falling wedges via pivot detection + trendline regression, the same
// approach a "starter Python scanner" would use — ported to JS so this app
// stays single-runtime instead of adding a Python process/dependency chain.
//
// This is a scanner, not a signal generator: it flags geometric candidates
// for a human (or a further confirmation layer — breakout candle, volume,
// higher-timeframe trend, invalidation level) to evaluate, not something to
// trade on directly.
// api.binance.com geo-blocks several regions (HTTP 451) on its trading API,
// including US-hosted servers. data-api.binance.vision is Binance's own
// public-data-only mirror — no auth, market data only, not geo-restricted —
// meant for exactly this read-only use case.
const BINANCE_KLINES_URL = "https://data-api.binance.vision/api/v3/klines";

const { rsi, dropUnclosedCandle } = require("./signal-screener");

// Our preset intervals (shared with the AI Analysis page) use TradingView's
// spelling; Binance's klines endpoint wants its own enum.
const BINANCE_INTERVAL = {
  "15m": "15m",
  "1h": "1h",
  "4h": "4h",
  "1D": "1d",
  "1W": "1w",
  "1M": "1M",
};

// Every Binance-tradeable preset symbol is scanned across all of these, so
// a setup forming on one timeframe isn't missed just because the preset's
// display interval is another.
const SCAN_INTERVALS = ["1h", "4h", "1D"];

// Binance answers 429 when a client exceeds its request weight and 418 once
// it keeps going after that (an IP ban). Both carry Retry-After in seconds.
const RATE_LIMIT_STATUSES = new Set([429, 418]);

// Request-pacing knobs, kept apart from DEFAULTS (which tune detection).
const FETCH_DEFAULTS = {
  // HTTP requests to Binance in flight at once, across every caller of this
  // service (scanAll, trade context, the route), not per scanAll call.
  concurrency: 6,
  // Retries after a 429/418 before the job reports the error.
  maxRetries: 2,
  // Backoff when the response has no usable Retry-After.
  retryBaseMs: 1000,
  // A Retry-After longer than this (418 bans run minutes to days) fails the
  // job at once instead of holding a page request open.
  maxRetryWaitMs: 30_000,
};

const DEFAULTS = {
  window: 36,
  impulseWindow: 20,
  pivotOrder: 3,
  minR2: 0.35,
  impulseMin: 0.04,
  breakoutBuffer: 0.002,
  rsiLen: 14,
  // Ignore divergences whose second pivot is older than this many bars —
  // a divergence that resolved 30 bars ago is history, not a setup.
  divergenceMaxAge: 12,
  // Minimum RSI-points and price-percent separation between the two pivots,
  // so near-equal pivots don't read as divergence.
  divergenceMinRsiDelta: 1.5,
  divergenceMinPriceDeltaPct: 0.1,
};

function linearRegression(points) {
  const n = points.length;
  if (n < 2) return null;
  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumXX = 0;
  for (const [x, y] of points) {
    sumX += x;
    sumY += y;
    sumXY += x * y;
    sumXX += x * x;
  }
  const denom = n * sumXX - sumX * sumX;
  if (denom === 0) return null;
  const slope = (n * sumXY - sumX * sumY) / denom;
  const intercept = (sumY - slope * sumX) / n;

  const meanY = sumY / n;
  let ssTot = 0;
  let ssRes = 0;
  for (const [x, y] of points) {
    const predicted = slope * x + intercept;
    ssRes += (y - predicted) ** 2;
    ssTot += (y - meanY) ** 2;
  }
  const r2 = ssTot === 0 ? 1 : 1 - ssRes / ssTot;
  return { slope, intercept, r2 };
}

// A candle is a pivot high/low if its high/low is the extreme within `order`
// bars on each side — the standard "fractal" pivot definition. Bars to the
// left must be strictly lower (higher for lows), so a flat top or bottom of
// equal prices yields one pivot, its first bar, not one per bar. Duplicates
// would double-weight one level in the trendline fit, and could become the
// "last two pivots" a divergence compares, hiding the real earlier swing.
function findPivots(candles, order) {
  const highs = [];
  const lows = [];
  for (let i = order; i < candles.length - order; i++) {
    let isHigh = true;
    let isLow = true;
    for (let j = i - order; j <= i + order && (isHigh || isLow); j++) {
      if (j === i) continue;
      const c = candles[j];
      if (j < i ? c.high >= candles[i].high : c.high > candles[i].high) isHigh = false;
      if (j < i ? c.low <= candles[i].low : c.low < candles[i].low) isLow = false;
    }
    if (isHigh) highs.push([i, candles[i].high]);
    if (isLow) lows.push([i, candles[i].low]);
  }
  return { highs, lows };
}

function priceAt(line, x) {
  return line.slope * x + line.intercept;
}

/**
 * Classifies the geometry of the last `window` candles into a wedge, a flag,
 * or no pattern. Returns null when there isn't enough pivot data to fit both
 * trendlines with an acceptable R^2.
 */
function classifyWindow(candles, opts, impulseCandles = []) {
  if (candles.length < opts.window) return null;
  const { highs, lows } = findPivots(candles, opts.pivotOrder);
  if (highs.length < 3 || lows.length < 3) return null;

  const upper = linearRegression(highs);
  const lower = linearRegression(lows);
  if (!upper || !lower) return null;
  if (upper.r2 < opts.minR2 || lower.r2 < opts.minR2) return null;

  const firstX = 0;
  const lastX = candles.length - 1;
  const startWidth = priceAt(upper, firstX) - priceAt(lower, firstX);
  const endWidth = priceAt(upper, lastX) - priceAt(lower, lastX);
  if (startWidth <= 0 || endWidth <= 0) return null;
  const widthRatio = endWidth / startWidth;
  const isCompressing = widthRatio < 0.85;

  const lastClose = candles[candles.length - 1].close;
  const upperNow = priceAt(upper, lastX);
  const lowerNow = priceAt(lower, lastX);
  const breakoutUp = lastClose > upperNow * (1 + opts.breakoutBuffer);
  const breakoutDown = lastClose < lowerNow * (1 - opts.breakoutBuffer);
  const direction = breakoutUp ? "bullish" : breakoutDown ? "bearish" : null;
  const previousClose = candles[lastX - 1].close;
  const crossed = breakoutUp
    ? previousClose <= priceAt(upper, lastX - 1) * (1 + opts.breakoutBuffer)
    : breakoutDown && previousClose >= priceAt(lower, lastX - 1) * (1 - opts.breakoutBuffer);

  const impulseReturn = impulseCandles.length
    ? (impulseCandles[impulseCandles.length - 1].close - impulseCandles[0].close) / impulseCandles[0].close
    : 0;

  const consolidationVolume = avg(candles.map((c) => c.volume));
  const impulseVolume = impulseCandles.length ? avg(impulseCandles.map((c) => c.volume)) : consolidationVolume;
  const volumeRatio = impulseVolume > 0 ? consolidationVolume / impulseVolume : 1;

  const r2 = Math.min(upper.r2, lower.r2);

  // Trendline endpoints evaluated at the window edges, so the client can
  // draw the fitted lines over the candles without re-running the fit.
  const lines = {
    upper: { y0: priceAt(upper, firstX), y1: priceAt(upper, lastX) },
    lower: { y0: priceAt(lower, firstX), y1: priceAt(lower, lastX) },
  };

  // Wedges: both trendlines slope the same direction and converge.
  if (upper.slope > 0 && lower.slope > 0 && lower.slope > upper.slope && isCompressing) {
    return build("Rising Wedge", "bearish", direction, crossed, r2, widthRatio, impulseReturn, volumeRatio, lines);
  }
  if (upper.slope < 0 && lower.slope < 0 && Math.abs(upper.slope) > Math.abs(lower.slope) && isCompressing) {
    return build("Falling Wedge", "bullish", direction, crossed, r2, widthRatio, impulseReturn, volumeRatio, lines);
  }

  // Flags: a strong directional pole, then a roughly parallel, opposite (or
  // sideways) consolidation channel.
  const isParallel = Math.abs(upper.slope - lower.slope) < Math.abs(upper.slope + lower.slope || 1) * 0.6 + 1e-9;
  if (impulseReturn >= opts.impulseMin && upper.slope <= 0 && lower.slope <= 0 && isParallel) {
    return build("Bull Flag", "bullish", direction, crossed, r2, widthRatio, impulseReturn, volumeRatio, lines);
  }
  if (impulseReturn <= -opts.impulseMin && upper.slope >= 0 && lower.slope >= 0 && isParallel) {
    return build("Bear Flag", "bearish", direction, crossed, r2, widthRatio, impulseReturn, volumeRatio, lines);
  }

  return null;
}

function avg(values) {
  return values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : 0;
}

/**
 * RSI divergence against price, using the same fractal pivots as the
 * pattern detector. Compares the last two pivot lows (bullish variants) and
 * the last two pivot highs (bearish variants):
 *   price LL + RSI HL -> Regular Bullish   (reversal warning in a downtrend)
 *   price HL + RSI LL -> Hidden Bullish    (continuation signal in an uptrend)
 *   price HH + RSI LH -> Regular Bearish   (reversal warning in an uptrend)
 *   price LH + RSI HH -> Hidden Bearish    (continuation signal in a downtrend)
 * Returns the freshest qualifying divergence, or null.
 */
function detectDivergence(candles, opts) {
  const closes = candles.map((c) => c.close);
  const rsiSeries = rsi(closes, opts.rsiLen);
  const { highs, lows } = findPivots(candles, opts.pivotOrder);
  const lastIndex = candles.length - 1;
  const candidates = [];

  function compare(pivots, kind) {
    if (pivots.length < 2) return;
    const [i1, p1] = pivots[pivots.length - 2];
    const [i2, p2] = pivots[pivots.length - 1];
    const r1 = rsiSeries[i1];
    const r2 = rsiSeries[i2];
    if (r1 == null || r2 == null) return;
    const barsAgo = lastIndex - i2;
    if (barsAgo > opts.divergenceMaxAge) return;
    const priceDeltaPct = ((p2 - p1) / p1) * 100;
    const rsiDelta = r2 - r1;
    if (Math.abs(priceDeltaPct) < opts.divergenceMinPriceDeltaPct) return;
    if (Math.abs(rsiDelta) < opts.divergenceMinRsiDelta) return;

    let type = null;
    if (kind === "low" && priceDeltaPct < 0 && rsiDelta > 0) type = "Regular Bullish";
    if (kind === "low" && priceDeltaPct > 0 && rsiDelta < 0) type = "Hidden Bullish";
    if (kind === "high" && priceDeltaPct > 0 && rsiDelta < 0) type = "Regular Bearish";
    if (kind === "high" && priceDeltaPct < 0 && rsiDelta > 0) type = "Hidden Bearish";
    if (!type) return;

    candidates.push({
      type,
      bias: type.endsWith("Bullish") ? "bullish" : "bearish",
      indicator: "RSI",
      priceDeltaPct: Number(priceDeltaPct.toFixed(2)),
      rsiDelta: Number(rsiDelta.toFixed(1)),
      barsAgo,
      // Indices are into the candle array the detector ran on; scanToken
      // rebases them onto the chart slice it returns to the client.
      pivots: [
        { index: i1, price: p1 },
        { index: i2, price: p2 },
      ],
    });
  }

  compare(lows, "low");
  compare(highs, "high");
  if (!candidates.length) return null;
  candidates.sort((a, b) => a.barsAgo - b.barsAgo);
  return candidates[0];
}

function build(pattern, setupBias, direction, crossed, r2, widthRatio, impulseReturn, volumeRatio, lines) {
  // Simple composite score, 0-100: fit quality, compression, impulse
  // strength, and a declining-volume-into-consolidation bonus all push it up.
  const compressionScore = Math.max(0, 1 - widthRatio) * 100;
  const impulseScore = Math.min(1, Math.abs(impulseReturn) / 0.1) * 100;
  const volumeScore = volumeRatio < 1 ? (1 - volumeRatio) * 100 : 0;
  const score = Math.round(r2 * 40 + compressionScore * 0.25 + impulseScore * 0.2 + volumeScore * 0.15);
  return {
    pattern,
    bias: direction || setupBias,
    setupBias,
    status: direction ? "breakout" : "forming",
    breakoutCrossed: crossed,
    score: Math.max(0, Math.min(100, score)),
    widthRatio: Number(widthRatio.toFixed(3)),
    impulseReturnPct: Number((impulseReturn * 100).toFixed(2)),
    volumeRatio: Number(volumeRatio.toFixed(2)),
    lines,
  };
}

/**
 * Minimal promise semaphore: run(fn) starts fn once fewer than `max` runs are
 * active, in FIFO order. No dependency; enough for pacing one HTTP client.
 */
function createLimiter(max) {
  const limit = Math.max(1, Math.floor(Number(max)) || 1);
  let active = 0;
  const queue = [];
  const next = () => {
    if (active >= limit || !queue.length) return;
    active += 1;
    const { fn, resolve, reject } = queue.shift();
    Promise.resolve()
      .then(fn)
      .then(resolve, reject)
      .finally(() => {
        active -= 1;
        next();
      });
  };
  return {
    run(fn) {
      return new Promise((resolve, reject) => {
        queue.push({ fn, resolve, reject });
        next();
      });
    },
    get active() {
      return active;
    },
  };
}

// Retry-After is either delta-seconds or an HTTP date. Returns ms, or null
// when the header is absent or unparseable.
function parseRetryAfter(value, now = Date.now()) {
  if (value == null || value === "") return null;
  const text = String(value).trim();
  if (/^\d+(\.\d+)?$/.test(text)) return Math.round(Number(text) * 1000);
  const at = Date.parse(text);
  return Number.isFinite(at) ? Math.max(0, at - now) : null;
}

function readHeader(res, name) {
  const headers = res && res.headers;
  if (!headers) return null;
  if (typeof headers.get === "function") return headers.get(name);
  return headers[name] ?? headers[name.toLowerCase()] ?? null;
}

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class PatternScannerService {
  constructor({ cache, cacheMs, tokens, options, fetchOptions, sleep } = {}) {
    this._cache = cache;
    this._cacheMs = cacheMs || 5 * 60 * 1000;
    this._tokens = tokens || [];
    this._options = { ...DEFAULTS, ...(options || {}) };
    this._fetchOptions = { ...FETCH_DEFAULTS, ...(fetchOptions || {}) };
    this._limiter = createLimiter(this._fetchOptions.concurrency);
    this._sleep = sleep || defaultSleep;
    // One shared cooldown: after a 429/418 every queued request waits it
    // out, rather than each job spending its own request to learn the same.
    this._rateLimitedUntil = 0;
    // scanToken loads in flight, by cache key, so an overlapping caller
    // (forced or not) awaits the same fetch instead of duplicating it.
    this._inflight = new Map();
  }

  async _fetchKlines(pair, binanceInterval) {
    // The extra rsiLen covers RSI warm-up so divergence pivots near the start
    // of the pattern window still have valid RSI values to compare.
    const limit = this._options.window + this._options.impulseWindow + this._options.pivotOrder * 2 + this._options.rsiLen + 5;
    const url = `${BINANCE_KLINES_URL}?symbol=${encodeURIComponent(pair)}&interval=${encodeURIComponent(binanceInterval)}&limit=${limit}`;
    const { maxRetries, retryBaseMs, maxRetryWaitMs } = this._fetchOptions;
    let res;
    let rows;
    for (let attempt = 0; ; attempt++) {
      // The slot covers the body read too: the connection is still open
      // until the JSON has arrived.
      ({ res, rows } = await this._limiter.run(async () => {
        const wait = this._rateLimitedUntil - Date.now();
        // During a long ban, report it instead of waiting it out or sending
        // more requests (Binance lengthens bans for clients that keep going).
        if (wait > maxRetryWaitMs) {
          throw new Error(`Binance klines rate limited for ${pair} ${binanceInterval} (cooling down ${Math.ceil(wait / 1000)}s)`);
        }
        if (wait > 0) await this._sleep(wait);
        const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
        return { res: response, rows: response.ok ? await response.json() : null };
      }));
      if (!RATE_LIMIT_STATUSES.has(res.status)) break;

      const retryAfterMs = parseRetryAfter(readHeader(res, "retry-after"));
      const waitMs = retryAfterMs ?? retryBaseMs * 2 ** attempt;
      this._rateLimitedUntil = Math.max(this._rateLimitedUntil, Date.now() + waitMs);
      if (attempt >= maxRetries || waitMs > maxRetryWaitMs) {
        const hint = retryAfterMs != null ? ` (retry after ${Math.ceil(retryAfterMs / 1000)}s)` : "";
        throw new Error(`Binance klines rate limited HTTP ${res.status} for ${pair} ${binanceInterval}${hint}`);
      }
      // Sleep outside the limiter so a waiting retry doesn't hold a slot;
      // the cooldown above already holds every other request back.
      await this._sleep(waitMs);
    }
    if (!res.ok) {
      throw new Error(`Binance klines HTTP ${res.status} for ${pair} ${binanceInterval}`);
    }
    return rows.map((row) => ({
      openTime: row[0],
      open: Number(row[1]),
      high: Number(row[2]),
      low: Number(row[3]),
      close: Number(row[4]),
      volume: Number(row[5]),
      closeTime: Number(row[6]),
    }));
  }

  /**
   * Scans one Binance spot pair (e.g. "BTCUSDT") on one interval for both a
   * flag/wedge pattern and an RSI divergence.
   */
  async scanToken(pair, interval, { force } = {}) {
    const label = pair.replace(/USDT$/, "");
    const binanceInterval = BINANCE_INTERVAL[interval];
    if (!binanceInterval) {
      return { symbol: pair, label, interval, pattern: null, divergence: null, error: `Unsupported interval "${interval}"` };
    }
    const key = `pattern-scan:${pair}:${binanceInterval}`;
    const load = async () => {
      // Confirm on closed candles only — a live candle poking through a
      // trendline mid-bar would flip breakout status back and forth the same
      // way it whipsawed the screener's borderline signals.
      const candles = dropUnclosedCandle(await this._fetchKlines(pair, binanceInterval));
      const windowed = candles.slice(-this._options.window);
      const impulse = candles.slice(-this._options.window - this._options.impulseWindow, -this._options.window);
      const detection = classifyWindow(windowed, this._options, impulse);
      const divergence = detectDivergence(candles, this._options);

      // Only hits carry chart data — 75 combos of mostly-empty results would
      // otherwise ship thousands of candles nobody renders. The slice starts
      // early enough to include the first divergence pivot when there is one,
      // and all x coordinates are rebased onto the slice.
      let chart = null;
      if (detection || divergence) {
        const windowStart = candles.length - windowed.length;
        let chartStart = windowStart;
        if (divergence) chartStart = Math.min(chartStart, Math.max(0, divergence.pivots[0].index - 2));
        chart = {
          candles: candles.slice(chartStart).map((c) => [c.openTime, c.open, c.high, c.low, c.close]),
          pattern: detection
            ? { x0: windowStart - chartStart, x1: candles.length - 1 - chartStart, upper: detection.lines.upper, lower: detection.lines.lower }
            : null,
          divergence: divergence
            ? { pivots: divergence.pivots.map((p) => ({ x: p.index - chartStart, price: p.price })) }
            : null,
        };
      }
      return {
        detection,
        divergence,
        chart,
        scannedAt: new Date().toISOString(),
        // The closed candle the detection ran on, so a reader can separate a
        // quiet scan from one whose feed stopped advancing.
        candleCloseTime: candles.length && Number.isFinite(candles[candles.length - 1].closeTime)
          ? candles[candles.length - 1].closeTime
          : null,
        candleCount: candles.length,
      };
    };
    try {
      const result = await this._loadShared(key, force, load);
      // The raw geometry (trendline endpoints, pivot indices) lives on
      // result.chart in rebased coordinates; don't also ship it inside the
      // pattern/divergence summaries.
      const { pivots, ...divergencePublic } = result.divergence || {};
      const pivotTimes = result.chart?.divergence?.pivots.map(({ x }) => result.chart.candles[x][0]);
      const { lines, ...patternPublic } = result.detection || {};
      return {
        symbol: pair,
        label,
        interval,
        pattern: result.detection ? patternPublic : null,
        divergence: result.divergence ? { ...divergencePublic, pivotTimes } : null,
        chart: result.chart || null,
        scannedAt: result.scannedAt,
        candleCloseTime: Number.isFinite(result.candleCloseTime) ? result.candleCloseTime : null,
      };
    } catch (err) {
      return { symbol: pair, label, interval, pattern: null, divergence: null, error: err.message };
    }
  }

  // A forced refresh bypasses the cache but not a load already in flight: if
  // one is running for this key, every caller awaits it.
  _loadShared(key, force, load) {
    const pending = this._inflight.get(key);
    if (pending) return pending;
    const promise = Promise.resolve()
      .then(() => (force
        ? load().then((value) => this._cache.set(key, value, this._cacheMs))
        : this._cache.getOrLoad(key, this._cacheMs, load)))
      .finally(() => {
        if (this._inflight.get(key) === promise) this._inflight.delete(key);
      });
    this._inflight.set(key, promise);
    return promise;
  }

  get scanIntervals() {
    return SCAN_INTERVALS;
  }

  /**
   * The universe one scan should cover. The Pattern Scanner route reads its
   * configured list from the screener settings store and passes it per call,
   * because the list is operator-editable at runtime and a value captured at
   * construction would go stale the moment it was saved. Omitting it keeps
   * the constructor's list, which is what the signal bot's default still
   * wants. Cache keys are per symbol + interval either way, so a symbol this
   * scanner shares with an earlier pass is not re-fetched.
   */
  _resolveSymbols(symbols) {
    if (!Array.isArray(symbols)) return this._tokens;
    const seen = new Set();
    const resolved = [];
    for (const entry of symbols) {
      const symbol = String(entry == null ? "" : entry).trim().toUpperCase();
      if (!symbol || seen.has(symbol)) continue;
      seen.add(symbol);
      resolved.push(symbol);
    }
    // An explicitly empty array means "scan nothing", not "fall back to the
    // defaults": an operator who cleared this screener's universe gets an
    // empty page rather than the list the page no longer claims to show.
    return resolved;
  }

  // Every job starts at once, but each one's HTTP goes through the shared
  // limiter in _fetchKlines, so at most fetchOptions.concurrency requests are
  // in flight however large the universe (or however many scans overlap).
  // Results keep job order; a failed job resolves to { symbol, interval, error }.
  async scanAll({ force, symbols } = {}) {
    const jobs = [];
    for (const pair of this._resolveSymbols(symbols)) {
      for (const interval of SCAN_INTERVALS) {
        jobs.push(this.scanToken(pair, interval, { force }));
      }
    }
    return Promise.all(jobs);
  }
}

module.exports = { PatternScannerService, createLimiter, parseRetryAfter, classifyWindow, detectDivergence, findPivots, linearRegression, SCAN_INTERVALS, DEFAULTS };
