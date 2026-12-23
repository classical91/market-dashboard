"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { barIndex, executions, paperWindow, defaultTrade } = require("../public/assets/js/trade-review");
const { fills } = require("../public/assets/js/lab-chart");
const at = ms => new Date(ms).toISOString();
const bars = [60000, 120000, 240000].map(openTime => ({ openTime, closeTime: openTime + 59999 }));
const trade = { direction: "LONG", openedAt: at(61001), entryPrice: 10, initialSize: 2,
  exits: [{ at: at(125000), price: 12, size: 1, reason: "TP1" }] };

test("paper fills map to the containing candle without bridging gaps", () => {
  assert.deepEqual([59999, 60000, 119999, 120000, 180000, 300000].map(t => barIndex(bars, at(t))),
    [-1, 0, 0, 1, -1, -1]);
  assert.equal(barIndex(bars, "bad"), -1);
});

test("open trades retain partial exits and never get a synthetic close", () => {
  assert.deepEqual(executions(trade).map(e => e.label), ["Entry", "Partial exit"]);
  assert.deepEqual(fills(bars, [trade], trade).map(m => [m.time, m.text]), [[60, "Long entry"], [120, "Partial exit"]]);
});

test("partial and final fills within one candle remain distinguishable", () => {
  const closed = { ...trade, closedAt: at(130000), exits: [...trade.exits, { at: at(130000), price: 15 }] };
  assert.deepEqual(fills(bars, [closed], closed).map(m => m.text), ["Long entry", "Partial exit", "Exit"]);
  assert.deepEqual(executions(closed).map(e => e.price), [10, 12, 15]);
});

test("legacy trades use the recorded final price only once", () => {
  const closed = { ...trade, exits: [], closedAt: at(125000), exitPrice: 13 };
  assert.deepEqual(executions(closed).map(e => e.price), [10, 13]);
  assert.equal(closed.exits.length, 0);
});

test("long paper holds widen the interval to fit the candle request", () => {
  const position = { ...trade, meta: { timeframe: "5m" } };
  assert.equal(paperWindow(position, 240000).tf, "5m");
  const range = paperWindow(position, 30 * 86400000);
  assert.equal(range.tf, "1h");
  assert.ok((range.end - range.start) / 3600000 < 1000);
  assert.equal(paperWindow(position, 0), null);
});

test("an account opens on its newest open trade before a newer closed one", () => {
  const open = { id: "open", closedAt: null };
  const closed = { id: "closed", closedAt: "2026-01-02T00:00:00Z" };
  assert.equal(defaultTrade([open, closed]), open);
  assert.equal(defaultTrade([closed]), closed);
  assert.equal(defaultTrade([]), undefined);
});

test("the performance curve ends at live equity and survives a shortened history", () => {
  const { points, series } = require("../public/assets/js/lab-equity");
  const closed = (s, pnl) => ({ openedAt: at(1000), closedAt: at(s * 1000), pnl });
  // 100 to start, +20 before the history we hold, then +30 and -60, then open.
  const rows = points({
    stats: { startingBalance: 100, balance: 85, equity: 80 },
    history: [closed(30, -60), closed(20, 30)],
    openPositions: [{ realizedPnl: -5 }],
  }, 40000);
  assert.deepEqual(series(rows, "equity", "dollar"), [
    { time: 0, value: 120 }, { time: 20, value: 150 }, { time: 30, value: 90 }, { time: 40, value: 80 }]);
  assert.deepEqual(series(rows, "pnl", "percent").map(p => p.value), [20, 50, -10, -20]);
  assert.deepEqual(series(rows, "drawdown", "dollar").map(p => p.value), [0, 0, -60, -70]);
  assert.equal(series(rows, "drawdown", "percent")[2].value, -40);
  assert.deepEqual(points({ stats: {}, history: [] }), []);
  // Trades closing in the same second share one point: chart times must be unique.
  assert.equal(points({ stats: { balance: 3, equity: 3 }, history: [closed(9, 1), closed(9, 2)] }, 40000).length, 3);
});
