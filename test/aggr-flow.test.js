"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { query, match } = require("../public/assets/js/aggr-flow");

const start = Date.UTC(2026, 5, 1);
const hour = 3600000;
const trade = end => ({ openedAt: new Date(end - 1).toISOString(), direction: "LONG" });
const run = { bars: 500, symbol: "BTCUSDT", interval: "4h", trades: [trade(start + 4 * hour)] };
const point = (at, buy, sell) => ["BINANCE:btcusdt", sell, at / 1000, buy];
const response = results => ({ format: "point", columns: { market: 0, vsell: 1, time: 2, vbuy: 3 }, results });

test("requests Binance spot history ending at the entry close and ignores later volume", () => {
  const req = query(run, start + 4 * hour);
  assert.equal(req.url, "https://api.aggr.trade/historical/1780272000000/1780286400000/14400000/BINANCE%3Abtcusdt");
  const rows = match(req, response([point(start, 10, 3), point(start + 4 * hour, 0, 99)]));
  assert.equal(rows[0].delta, 7);
  assert.equal(rows[0].trade, run.trades[0]);
});

test("incomplete candles, empty runs and invalid symbols do not trigger lookups", () => {
  assert.equal(query(run, start), null);
  assert.equal(query({ ...run, trades: [] }), null);
  assert.equal(query({ ...run, symbol: "../ETH" }), null);
});

test("missing, ambiguous and unrelated points stay unknown", () => {
  const req = query(run, start + 5 * hour);
  const p = point(start, 0, 3);
  for (const points of [[], [p, p], [point(start, null, 3)], [["BINANCE:ethusdt", ...p.slice(1)]]]) {
    assert.equal(match(req, response(points))[0].delta, undefined);
  }
  assert.equal(match(req, response([p]))[0].delta, -3);
  assert.throws(() => match(req, { error: "unavailable" }));
});

test("weekly entries require all seven UTC days", () => {
  const end = start + 168 * hour;
  const req = query({ ...run, interval: "1W", trades: [trade(end)] }, end);
  const points = Array.from({ length: 7 }, (_, i) => point(start + i * 24 * hour, 10, 6));
  assert.equal(match(req, response(points))[0].delta, 28);
  assert.equal(match(req, response(points.slice(1)))[0].delta, undefined);
});
