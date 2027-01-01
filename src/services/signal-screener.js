// Ports the "Razor Phantom Screener" Pine Script's multi-check confluence
// signal (RSI / MACD / VWAP / volume / EMA20-50 / EMA200 vs price) to JS
// against Binance spot klines, since our capture pipeline is spot-only —
// the original script watches Binance USDT-margined perpetuals (the ".P"
// suffix), which need Binance's separate futures API and aren't wired up
// here. Spot price action for the same pairs is a close proxy.
const BINANCE_KLINES_URL = "https://data-api.binance.vision/api/v3/klines";

// Binance kline intervals this app will request. Kept deliberately explicit
// rather than passing the caller's string through: an unsupported interval
// should be a named error here, not an opaque 400 from Binance several layers
// down. Widened beyond 1h/4h/1D so research can ask the same strategy question
// on the timeframe it was actually designed for — a breakout strategy and a
// reversion strategy do not live on the same clock.
const timeframes = require("../../public/assets/js/market-timeframes");
const INTERVAL_MAP = Object.fromEntries([
  "1m", "2m", "3m", "5m", "10m", "15m", "30m", "1h", "2h", "4h", "6h", "8h", "12h", "1D", "3D", "1W", "1M", "3M",
].map(tf => [tf, timeframes.binance(tf)]));

// Shared top-tokens universe (spot equivalents of the original screener's
// USDT-perpetual list, extended to 25).
const { TOP_TOKENS: DEFAULT_TOKENS } = require("../config/market-symbols");
const { calculateLocalExtremes } = require("./local-extreme-engine");
const { toDirectionalBias, toLocalExtremes } = require("./screener-projections");

// Binance's last kline row is the live, still-open candle. Scoring it makes
// borderline tokens whipsaw: on 1D the candle mutates all day, so a token
// sitting at exactly minChecks (RSI ~50, price ~VWAP) flips LONG/SHORT on
// every 15-minute bot scan — observed as PENDLE 1D alternating SHORT→LONG→
// SHORT within hours. Signals confirm on bar close instead, the standard
// TradingView "on bar close" alert semantics: a 1D signal can then change
// at most once per day.
function dropUnclosedCandle(candles, now = Date.now()) {
  if (!candles.length) return candles;
  const last = candles[candles.length - 1];
  return last.closeTime && last.closeTime > now ? candles.slice(0, -1) : candles;
}

function sma(values, length, endIndex) {
  let sum = 0;
  for (let i = endIndex - length + 1; i <= endIndex; i++) sum += values[i];
  return sum / length;
}

// Standard EMA, seeded with an SMA over the first `length` values.
function ema(values, length) {
  const out = new Array(values.length).fill(null);
  if (values.length < length) return out;
  const k = 2 / (length + 1);
  let prev = sma(values, length, length - 1);
  out[length - 1] = prev;
  for (let i = length; i < values.length; i++) {
    prev = values[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

function rsi(closes, length) {
  const out = new Array(closes.length).fill(null);
  if (closes.length < length + 1) return out;
  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 1; i <= length; i++) {
    const change = closes[i] - closes[i - 1];
    avgGain += Math.max(change, 0);
    avgLoss += Math.max(-change, 0);
  }
  avgGain /= length;
  avgLoss /= length;
  out[length] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  for (let i = length + 1; i < closes.length; i++) {
    const change = closes[i] - closes[i - 1];
    const gain = Math.max(change, 0);
    const loss = Math.max(-change, 0);
    avgGain = (avgGain * (length - 1) + gain) / length;
    avgLoss = (avgLoss * (length - 1) + loss) / length;
    out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}

function macd(closes, fastLen, slowLen, signalLen) {
  const fast = ema(closes, fastLen);
  const slow = ema(closes, slowLen);
  const macdLine = closes.map((_, i) => (fast[i] != null && slow[i] != null ? fast[i] - slow[i] : null));
  const firstValid = macdLine.findIndex((v) => v != null);
  const compact = macdLine.slice(firstValid).map((v) => v ?? 0);
  const signalCompact = ema(compact, signalLen);
  const signalLine = new Array(closes.length).fill(null);
  for (let i = 0; i < signalCompact.length; i++) {
    if (signalCompact[i] != null) signalLine[firstValid + i] = signalCompact[i];
  }
  return { macdLine, signalLine };
}

function vwapPeriodKey(openTime, anchor) {
  if (anchor === "year") return new Date(openTime).getUTCFullYear();
  if (anchor === "month") {
    const d = new Date(openTime);
    return d.getUTCFullYear() * 12 + d.getUTCMonth();
  }
  return Math.floor(openTime / 86400000);
}

// Anchored VWAP. Default anchor resets at each UTC day boundary (TradingView's
// default session anchor for intraday charts) rather than a true exchange
// session calendar — correct for 1h/4h candles, where a day spans many bars.
// A daily reset is meaningless on 1D candles though: each bar *is* one day,
// so it collapses VWAP to that bar's own typical price. Callers on the 1D
// interval should pass anchor="month" so the accumulation window is still
// longer than one bar.
function vwapSeries(candles, anchor = "day") {
  const out = new Array(candles.length).fill(null);
  let cumPV = 0;
  let cumV = 0;
  let currentPeriod = null;
  for (let i = 0; i < candles.length; i++) {
    const period = vwapPeriodKey(candles[i].openTime, anchor);
    if (period !== currentPeriod) {
      currentPeriod = period;
      cumPV = 0;
      cumV = 0;
    }
    const typical = (candles[i].high + candles[i].low + candles[i].close) / 3;
    cumPV += typical * candles[i].volume;
    cumV += candles[i].volume;
    out[i] = cumV > 0 ? cumPV / cumV : null;
  }
  return out;
}

// The reset period has to span many bars, or VWAP collapses to the bar's own
// typical price: a day on intraday candles, a month on daily ones, and a year
// on anything slower.
function vwapAnchorFor(interval) {
  if (interval === "1D") return "month";
  return ["3D", "1W", "1M", "3M"].includes(interval) ? "year" : "day";
}

function adxSeries(candles, length) {
  const n = candles.length;
  const plusDM = new Array(n).fill(0);
  const minusDM = new Array(n).fill(0);
  const tr = new Array(n).fill(0);
  for (let i = 1; i < n; i++) {
    const upMove = candles[i].high - candles[i - 1].high;
    const downMove = candles[i - 1].low - candles[i].low;
    plusDM[i] = upMove > downMove && upMove > 0 ? upMove : 0;
    minusDM[i] = downMove > upMove && downMove > 0 ? downMove : 0;
    tr[i] = Math.max(
      candles[i].high - candles[i].low,
      Math.abs(candles[i].high - candles[i - 1].close),
      Math.abs(candles[i].low - candles[i - 1].close),
    );
  }
  function wilderSmooth(values) {
    const out = new Array(n).fill(null);
    if (n <= length) return out;
    let sum = 0;
    for (let i = 1; i <= length; i++) sum += values[i];
    out[length] = sum;
    for (let i = length + 1; i < n; i++) {
      out[i] = out[i - 1] - out[i - 1] / length + values[i];
    }
    return out;
  }
  const smPlusDM = wilderSmooth(plusDM);
  const smMinusDM = wilderSmooth(minusDM);
  const smTR = wilderSmooth(tr);
  const dx = new Array(n).fill(null);
  for (let i = length; i < n; i++) {
    if (!smTR[i]) continue;
    const plusDI = (100 * smPlusDM[i]) / smTR[i];
    const minusDI = (100 * smMinusDM[i]) / smTR[i];
    const sum = plusDI + minusDI;
    dx[i] = sum === 0 ? 0 : (100 * Math.abs(plusDI - minusDI)) / sum;
  }
  const adx = new Array(n).fill(null);
  const firstDx = dx.findIndex((v) => v != null);
  if (firstDx === -1 || firstDx + length > n) return adx;
  adx[firstDx + length - 1] = sma(dx, length, firstDx + length - 1);
  for (let i = firstDx + length; i < n; i++) {
    adx[i] = (adx[i - 1] * (length - 1) + dx[i]) / length;
  }
  return adx;
}

class SignalScreenerService {
  constructor({ cache, cacheMs, tokens, options } = {}) {
    this._cache = cache;
    this._cacheMs = cacheMs || 5 * 60 * 1000;
    this._tokens = tokens && tokens.length ? tokens : DEFAULT_TOKENS;
    this._options = {
      rsiLen: 14,
      macdFast: 12,
      macdSlow: 26,
      macdSignal: 9,
      adxLen: 14,
      volLen: 20,
      minChecks: 4,
      ...(options || {}),
    };
  }

  async _fetchKlines(symbol, binanceInterval, interval = binanceInterval) {
    const limit = ["2m", "10m", "3M"].includes(interval) ? 1000 : 500;
    const url = `${BINANCE_KLINES_URL}?symbol=${encodeURIComponent(symbol)}&interval=${encodeURIComponent(binanceInterval)}&limit=${limit}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) {
      throw new Error(`Binance klines HTTP ${res.status} for ${symbol} ${binanceInterval}`);
    }
    const rows = await res.json();
    const candles = rows.map((row) => ({
      openTime: row[0],
      // The open is unused by the indicator maths, which works off closes and
      // the high/low range — but the backtester needs it to replay a bar in
      // order (open, then the extremes, then close) rather than as a single
      // point.
      open: Number(row[1]),
      high: Number(row[2]),
      low: Number(row[3]),
      close: Number(row[4]),
      volume: Number(row[5]),
      quoteVolume: Number(row[7]),
      takerBuyQuote: Number(row[10]),
      closeTime: Number(row[6]),
    }));
    return timeframes.aggregate(candles, interval);
  }

  _computeSignal(candles, minChecks, interval) {
    const closes = candles.map((c) => c.close);
    const volumes = candles.map((c) => c.volume);
    const last = candles.length - 1;

    const rsiSeries = rsi(closes, this._options.rsiLen);
    const { macdLine, signalLine } = macd(closes, this._options.macdFast, this._options.macdSlow, this._options.macdSignal);
    const vwap = vwapSeries(candles, vwapAnchorFor(interval));
    const ema20 = ema(closes, 20);
    const ema50 = ema(closes, 50);
    const ema200 = ema(closes, 200);
    const adx = adxSeries(candles, this._options.adxLen);
    const volSma = last >= this._options.volLen - 1 ? sma(volumes, this._options.volLen, last) : null;

    const r = rsiSeries[last];
    const macdBullish = macdLine[last] != null && signalLine[last] != null ? macdLine[last] > signalLine[last] : null;
    const aboveVwap = vwap[last] != null ? closes[last] > vwap[last] : null;
    const volAbove = volSma != null ? volumes[last] > volSma : null;
    const trendBullish = ema20[last] != null && ema50[last] != null ? ema20[last] > ema50[last] : null;
    const htfBullish = ema200[last] != null ? closes[last] > ema200[last] : null;

    if ([r, macdBullish, aboveVwap, volAbove, trendBullish, htfBullish].some((v) => v == null)) {
      return { error: "Not enough candle history for a stable signal yet" };
    }

    const bull = (r > 50 ? 1 : 0) + (macdBullish ? 1 : 0) + (aboveVwap ? 1 : 0) + (volAbove ? 1 : 0) + (trendBullish ? 1 : 0) + (htfBullish ? 1 : 0);
    const bear = (r < 50 ? 1 : 0) + (!macdBullish ? 1 : 0) + (!aboveVwap ? 1 : 0) + (volAbove ? 1 : 0) + (!trendBullish ? 1 : 0) + (!htfBullish ? 1 : 0);
    const isLong = bull >= minChecks && bull > bear;
    const isShort = bear >= minChecks && bear > bull;
    const signal = isLong ? "LONG" : isShort ? "SHORT" : "FLAT";
    const score = isLong ? Math.round((bull / 6) * 100) : isShort ? Math.round((bear / 6) * 100) : 50;
    const trendRegime = trendBullish && htfBullish ? "TREND_UP" : !trendBullish && !htfBullish ? "TREND_DOWN" : "MIXED";

    return {
      signal,
      score,
      rsi: Number(r.toFixed(1)),
      adx: adx[last] != null ? Number(adx[last].toFixed(1)) : null,
      price: closes[last],
      // Which closed candle these checks were confirmed on. Cached rows are
      // indistinguishable from fresh ones without it, so callers that display
      // a row cannot tell a current read from a stalled feed.
      candleCloseTime: Number.isFinite(candles[last].closeTime) ? candles[last].closeTime : null,
      trendRegime,
      extreme: calculateLocalExtremes(candles),
      indicators: {
        rsi: Number(r.toFixed(1)),
        adx: adx[last] != null ? Number(adx[last].toFixed(1)) : null,
        macdBullish,
        aboveVwap,
        volumeAboveAverage: volAbove,
        ema20AboveEma50: trendBullish,
        priceAboveEma200: htfBullish,
        bullishChecks: bull,
        bearishChecks: bear,
      },
    };
  }

  // `shareCandles` is for callers that read getCandles() for the same pair at
  // the same time: the scan then joins that download instead of repeating it.
  async scanToken(symbol, interval, minChecks, { force, shareCandles = false } = {}) {
    const binanceInterval = INTERVAL_MAP[interval];
    if (!binanceInterval) return { symbol, error: `Unsupported interval "${interval}"` };
    const resolvedMinChecks = minChecks ?? this._options.minChecks;
    const key = `signal-screener:${symbol}:${interval}:${resolvedMinChecks}`;
    const load = async () => {
      // Always a fresh download, never the cached snapshot, so a new scan is
      // not computed from candles that are already part-way through their TTL.
      const candles = shareCandles
        ? await this.getCandles(symbol, interval, { force: true })
        : await this._fetchKlines(symbol, binanceInterval, interval);
      const livePrice = candles.length ? candles[candles.length - 1].close : null;
      const result = this._computeSignal(dropUnclosedCandle(candles), resolvedMinChecks, interval);
      // Signal checks confirm on closed candles, but the displayed price
      // should still be current, not up to a full bar stale.
      if (!result.error && livePrice != null) result.price = livePrice;
      // Stamped inside the loader so it is cached with the payload: this is
      // when the row was computed, not when it was read back out.
      result.computedAt = new Date().toISOString();
      return result;
    };
    try {
      const result = force ? await this._cache.set(key, await load(), this._cacheMs) : await this._cache.getOrLoad(key, this._cacheMs, load);
      return { symbol, ...result };
    } catch (err) {
      return { symbol, error: err.message };
    }
  }

  /**
   * The universe one scan should cover. Callers that own a configured list
   * (the Directional Bias and Local Extremes routes read theirs from the
   * screener settings store) pass it per call rather than per instance,
   * because one service instance serves universes that differ per screener.
   * Omitting it keeps the constructor's list, which is what every other
   * caller — the signal bot's default, the decision engine — still wants.
   *
   * Note what this does *not* change: the per-symbol cache key. A symbol in
   * two universes on the same interval is still fetched and scored once.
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
    // An explicitly empty array means "scan nothing" — an operator who
    // cleared a screener's universe gets an empty page, not the full default
    // list the page no longer claims to show.
    return resolved;
  }

  async scanAll(interval, minChecks, { force, symbols } = {}) {
    const universe = this._resolveSymbols(symbols);
    return Promise.all(universe.map((symbol) => this.scanToken(symbol, interval, minChecks, { force })));
  }

  // Two projections of the scan above, for the Directional Bias and Local
  // Extremes pages. Both go through scanAll(), so a symbol the two pages
  // share costs one cached scan rather than two upstream Binance passes for
  // the same symbol + interval, and both pages always describe the same
  // candles. The two universes are configured independently — see
  // services/screener-settings.js — but they remain one engine over one
  // cache; the only thing that differs is which symbols are asked for.
  // No indicator is recomputed here — see services/screener-projections.js.
  async scanDirectionalBias(interval, minChecks, { force, symbols } = {}) {
    const rows = await this.scanAll(interval, minChecks, { force, symbols });
    // One clock for the whole scan, so two rows computed in the same pass
    // never report ages a second apart.
    const now = Date.now();
    return rows.map((row) => toDirectionalBias(row, interval, now));
  }

  async scanLocalExtremes(interval, minChecks, { force, symbols } = {}) {
    const rows = await this.scanAll(interval, minChecks, { force, symbols });
    const now = Date.now();
    return rows.map((row) => toLocalExtremes(row, interval, now));
  }

  // Raw candles for callers that need levels (swing highs/lows, ATR) rather
  // than the computed signal — cached separately so a decision-engine refresh
  // doesn't re-hit Binance for symbols the screener just pulled.
  async getCandles(symbol, interval, { force = false } = {}) {
    const binanceInterval = INTERVAL_MAP[interval];
    if (!binanceInterval) throw new Error(`Unsupported interval "${interval}"`);
    const key = `signal-screener:klines:${symbol}:${interval}`;
    const load = async () => {
      const candles = await this._fetchKlines(symbol, binanceInterval, interval);
      this._cache.set(key, candles, this._cacheMs);
      return candles;
    };
    // A forced read ignores the cached raw kline snapshot, but still shares a
    // concurrent refresh across all live-research runners. A zero-TTL refresh
    // key is never retained after loading; the ordinary key receives the new
    // finalized payload for other readers.
    const refresh = () => this._cache.getOrLoad(`${key}:forced-refresh`, 0, load);
    // An ordinary read that misses the cache joins a refresh already running.
    return force ? refresh() : this._cache.getOrLoad(key, this._cacheMs, refresh);
  }
}

module.exports = { SignalScreenerService, DEFAULT_TOKENS, INTERVAL_MAP, dropUnclosedCandle, rsi, ema, macd, vwapSeries, vwapAnchorFor, adxSeries };
