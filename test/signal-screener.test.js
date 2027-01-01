"use strict";

const test = require("node:test");
const assert = require("node:assert");

const { rsi, ema, macd, vwapSeries, vwapAnchorFor, adxSeries, dropUnclosedCandle, SignalScreenerService } = require("../src/services/signal-screener");
const { MemoryCache } = require("../src/services/cache");

test("ema converges to a constant series' value", () => {
  const closes = new Array(60).fill(42);
  const result = ema(closes, 20);
  assert.equal(result[59], 42);
});

test("rsi hits 100 on an unbroken uptrend and 0 on an unbroken downtrend", () => {
  const up = Array.from({ length: 30 }, (_, i) => 100 + i);
  const down = Array.from({ length: 30 }, (_, i) => 100 - i);
  assert.equal(rsi(up, 14)[29], 100);
  assert.equal(rsi(down, 14)[29], 0);
});

test("macd line is positive when a fast EMA is above a slow EMA (steady uptrend)", () => {
  const closes = Array.from({ length: 80 }, (_, i) => 100 + i * 0.5);
  const { macdLine, signalLine } = macd(closes, 12, 26, 9);
  const last = closes.length - 1;
  assert.ok(macdLine[last] > 0, "macd line should be positive in a steady uptrend");
  assert.ok(signalLine[last] != null, "signal line should be computed once warmed up");
});

test("vwapSeries resets at each UTC day boundary", () => {
  const dayMs = 86400000;
  const candles = [
    { openTime: 0, high: 10, low: 10, close: 10, volume: 100 },
    { openTime: 1000, high: 20, low: 20, close: 20, volume: 100 },
    // New UTC day: VWAP should reset and not be dragged down by day 1's prices.
    { openTime: dayMs, high: 100, low: 100, close: 100, volume: 100 },
  ];
  const result = vwapSeries(candles);
  assert.equal(result[2], 100);
});

test("vwapSeries with anchor='month' does not reset on daily candles", () => {
  // Regression test: on 1D candles, a day-anchored VWAP resets every single
  // bar, collapsing it to that bar's own typical price. A month anchor keeps
  // the accumulation window meaningfully longer than one 1D bar.
  const dayMs = 86400000;
  const candles = [
    { openTime: 0, high: 10, low: 10, close: 10, volume: 100 },
    { openTime: dayMs, high: 20, low: 20, close: 20, volume: 100 },
    { openTime: dayMs * 2, high: 100, low: 100, close: 100, volume: 100 },
  ];
  const dayAnchored = vwapSeries(candles, "day");
  const monthAnchored = vwapSeries(candles, "month");
  assert.equal(dayAnchored[2], 100, "day anchor collapses to the last bar's own typical price");
  assert.ok(monthAnchored[2] < 100, "month anchor should still be dragged down by the earlier bars");
});

test("every scanned interval gets a VWAP spanning more than one bar", () => {
  const DAY = 86400000;
  const steps = { "15m": DAY / 96, "1h": DAY / 24, "4h": DAY / 6, "12h": DAY / 2, "1D": DAY, "3D": 3 * DAY, "1W": 7 * DAY, "1M": 30 * DAY };
  for (const [interval, step] of Object.entries(steps)) {
    // Ends mid-year, mid-month and late in the day, clear of any reset.
    const end = Date.UTC(2026, 6, 20, 23, 0);
    const candles = Array.from({ length: 5 }, (_, i) => ({ openTime: end - (4 - i) * step, high: 10 * (i + 1), low: 10 * (i + 1), close: 10 * (i + 1), volume: 1 }));
    assert.ok(vwapSeries(candles, vwapAnchorFor(interval))[4] < 50, `${interval} VWAP is not just the last bar`);
  }
  assert.equal(vwapAnchorFor("4h"), "day");
  assert.equal(vwapAnchorFor("1D"), "month");
});

test("adxSeries returns null until warmed up, then a finite number", () => {
  const candles = Array.from({ length: 60 }, (_, i) => ({
    openTime: i * 3600000,
    high: 100 + i + 1,
    low: 100 + i - 1,
    close: 100 + i,
    volume: 100,
  }));
  const result = adxSeries(candles, 14);
  assert.equal(result[10], null);
  assert.ok(Number.isFinite(result[59]));
});

test("dropUnclosedCandle removes only a still-open last candle", () => {
  const now = 1000000;
  const closed = [{ close: 1, closeTime: now - 100 }, { close: 2, closeTime: now - 50 }];
  assert.equal(dropUnclosedCandle(closed, now).length, 2, "fully closed series stays intact");

  const withOpen = [...closed, { close: 3, closeTime: now + 500 }];
  const result = dropUnclosedCandle(withOpen, now);
  assert.equal(result.length, 2, "the open candle is dropped");
  assert.equal(result[1].close, 2);

  assert.equal(dropUnclosedCandle([], now).length, 0, "empty input stays empty");
});

test("a forced candle read replaces a cached unfinished kline with one fresh finalized payload", async () => {
  const closeTime = Date.now() - 1;
  let fetches = 0;
  let close = 100;
  const originalFetch = global.fetch;
  global.fetch = async () => {
    fetches += 1;
    return {
      ok: true,
      json: async () => [[closeTime - 3_599_999, "100", "105", "95", String(close), "1000", closeTime]],
    };
  };
  try {
    const service = new SignalScreenerService({ cache: new MemoryCache(), cacheMs: 300_000 });
    assert.equal((await service.getCandles("BTCUSDT", "1h"))[0].close, 100);

    close = 103;
    assert.equal((await service.getCandles("BTCUSDT", "1h"))[0].close, 100, "ordinary read stays cached");
    const [freshA, freshB] = await Promise.all([
      service.getCandles("BTCUSDT", "1h", { force: true }),
      service.getCandles("BTCUSDT", "1h", { force: true }),
    ]);

    assert.equal(freshA[0].close, 103);
    assert.equal(freshB[0].close, 103);
    assert.equal(fetches, 2, "concurrent runner refreshes coalesce into one Binance request");
  } finally {
    global.fetch = originalFetch;
  }
});

test("live research can request one-minute candles", async () => {
  const originalFetch = global.fetch;
  let requestedUrl = "";
  global.fetch = async (url) => {
    requestedUrl = String(url);
    return { ok: true, json: async () => [[0, "100", "101", "99", "100", "1000", 59_999]] };
  };
  try {
    const service = new SignalScreenerService({ cache: new MemoryCache() });
    const candles = await service.getCandles("BTCUSDT", "1m", { force: true });
    assert.equal(candles.length, 1);
    assert.match(requestedUrl, /interval=1m/);
  } finally {
    global.fetch = originalFetch;
  }
});

test("a wild still-open candle cannot flip the signal, but is shown as the live price", async () => {
  const rows = [];
  for (let i = 0; i < 500; i++) {
    const price = 100 + i * 0.3;
    // closeTime far in the past = closed.
    rows.push([i * 3600000, String(price), String(price + 1), String(price - 1), String(price), "1000", i * 3600000 + 3599999]);
  }
  // Live, unclosed candle crashing -50%: on the old behavior this would flip
  // several checks (RSI, VWAP, EMA200) intrabar; it must be ignored for the
  // signal while still supplying the displayed price.
  rows.push([500 * 3600000, "125", "126", "120", "124", "1000", Date.now() + 60 * 60 * 1000]);

  const originalFetch = global.fetch;
  global.fetch = async () => ({ ok: true, json: async () => rows });
  try {
    const service = new SignalScreenerService({ cache: new MemoryCache(), tokens: ["BTCUSDT"] });
    const result = await service.scanToken("BTCUSDT", "1h", 4);
    assert.equal(result.signal, "LONG", "signal must come from closed candles only");
    assert.equal(result.price, 124, "displayed price should still be the live close");
  } finally {
    global.fetch = originalFetch;
  }
});

test("SignalScreenerService.scanToken reports a LONG signal for a strong steady uptrend", async () => {
  const candles = [];
  for (let i = 0; i < 500; i++) {
    const price = 100 + i * 0.3;
    candles.push([i * 3600000, price, price + 1, price - 1, price, "1000"]);
  }
  const originalFetch = global.fetch;
  global.fetch = async () => ({ ok: true, json: async () => candles });
  try {
    const service = new SignalScreenerService({ cache: new MemoryCache(), tokens: ["BTCUSDT"] });
    const result = await service.scanToken("BTCUSDT", "1h", 4);
    assert.equal(result.symbol, "BTCUSDT");
    assert.equal(result.signal, "LONG");
    assert.ok(result.score >= 50);
    assert.equal(typeof result.extreme.bottom.score, "number");
    assert.equal(typeof result.extreme.top.score, "number");
    assert.ok(result.extreme.bottom.score >= 0 && result.extreme.bottom.score <= 100);
    assert.ok(result.extreme.top.score >= 0 && result.extreme.top.score <= 100);
  } finally {
    global.fetch = originalFetch;
  }
});

test("a scanned row says which closed candle it ran on and when it was computed", async () => {
  // A cached row is indistinguishable from a fresh one without these, so the
  // dashboards cannot tell current context from a stalled feed.
  const rows = [];
  for (let i = 0; i < 500; i++) {
    const price = 100 + i * 0.3;
    rows.push([i * 3600000, String(price), String(price + 1), String(price - 1), String(price), "1000", i * 3600000 + 3599999]);
  }
  const lastClosed = 499 * 3600000 + 3599999;
  // Still open, so the signal ignores it — and so does the reported candle time.
  rows.push([500 * 3600000, "250", "251", "249", "250", "1000", Date.now() + 3600000]);

  const originalFetch = global.fetch;
  global.fetch = async () => ({ ok: true, json: async () => rows });
  try {
    const cache = new MemoryCache();
    const service = new SignalScreenerService({ cache, tokens: ["BTCUSDT"] });
    const before = Date.now();
    const result = await service.scanToken("BTCUSDT", "1h", 4);

    assert.equal(result.candleCloseTime, lastClosed, "the unclosed candle must not be reported as the confirmed one");
    assert.ok(Date.parse(result.computedAt) >= before);

    // The stamp is cached with the payload: a later read reports when the row
    // was computed, not when it was read back out.
    await new Promise((resolve) => setTimeout(resolve, 5));
    const cached = await service.scanToken("BTCUSDT", "1h", 4);
    assert.equal(cached.computedAt, result.computedAt);
  } finally {
    global.fetch = originalFetch;
  }
});
