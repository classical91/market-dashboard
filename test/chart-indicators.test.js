"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { ema, bollinger, rsi, macd } = require("../public/assets/js/chart-indicators");
const { parsePrefs, paneLayout } = require("../public/assets/js/kucoin-chart");

const near = (a, b, tolerance = 1e-9) => assert.ok(Math.abs(a - b) <= tolerance, `${a} is not ${b}`);

test("EMA starts from the simple average and stays null until warm", () => {
  assert.deepEqual(ema([1, 2, 3, 4, 8], 3), [null, null, 2, 3, 5.5]);
  assert.deepEqual(ema([1, 2], 3), [null, null]);
});

test("Bollinger Bands use the population deviation", () => {
  const b = bollinger([2, 4, 4, 4, 5, 5, 7, 9], 8, 2);
  assert.deepEqual([b.lower[7], b.middle[7], b.upper[7]], [1, 5, 9]);
  assert.equal(b.upper[6], null);
});

test("RSI matches the published Wilder worked example", () => {
  const closes = [44.34, 44.09, 44.15, 43.61, 44.33, 44.83, 45.10, 45.42, 45.84, 46.08, 45.89, 46.03, 45.61, 46.28, 46.28, 46.00];
  const result = rsi(closes);
  assert.equal(result.length, closes.length);
  assert.equal(result[13], null);
  near(result[14], 70.46, 0.01);
  near(result[15], 66.25, 0.01);
  assert.equal(rsi(Array(20).fill(5))[19], 50);
  assert.equal(rsi([1, 2]).length, 2);
});

test("MACD lines up with its candles and handles short history", () => {
  const values = Array.from({ length: 60 }, (_, i) => i);
  const m = macd(values);
  assert.equal(m.line[24], null);
  near(m.line[25], 7);
  assert.equal(m.signal[32], null);
  near(m.signal[33], 7);
  near(m.histogram[59], 0);
  for (const list of Object.values(macd([1, 2, 3]))) assert.deepEqual(list, [null, null, null]);
});

test("chart preferences are validated and panes never overlap", () => {
  const saved = parsePrefs('{"interval":"4h","indicators":{"rsi":false,"bogus":true,"macd":"yes"}}', ["5s", "4h"]);
  assert.equal(saved.interval, "4h");
  assert.equal(saved.indicators.rsi, false);
  assert.equal(saved.indicators.macd, false);
  assert.equal("bogus" in saved.indicators, false);
  for (const text of [null, "{", "4", '{"interval":"9y"}']) assert.equal(parsePrefs(text, ["5s"]).interval, null);
  const { price, panes } = paneLayout({ volume: true, rsi: true, macd: true });
  assert.ok(1 - price.bottom <= panes.volume.top);
  assert.ok(1 - panes.volume.bottom <= panes.rsi.top);
  assert.ok(1 - panes.rsi.bottom <= panes.macd.top);
});
