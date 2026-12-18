"use strict";

// The Followed Accounts card in Settings → X Intelligence. The DOM is a thin
// layer over these helpers: which accounts a scope selects, which themes an
// account is in, and which of your X follows are not tracked yet.

const test = require("node:test");
const assert = require("node:assert");

const s = require("../public/assets/js/x-accounts-settings");

const accounts = [
  { handle: "Barchart", label: "Barchart", category: "Market Data" },
  { handle: "TechDev_52", label: "TechDev", category: "Crypto Traders" },
  { handle: "loner", label: "Lone Account", category: "Misc" },
];
const templates = [
  { id: "markets", name: "Crypto & Stocks", handles: ["barchart", "TechDev_52"] },
  { id: "data", name: "Data", handles: ["Barchart"] },
];

test("themesFor matches handles case-insensitively, in template order", () => {
  assert.deepEqual(s.themesFor("BARCHART", templates), ["markets", "data"]);
  assert.deepEqual(s.themesFor("@techdev_52", templates), ["markets"]);
  assert.deepEqual(s.themesFor("loner", templates), []);
});

test("filterAccounts scopes by theme, by no theme, and by search", () => {
  const handles = (list) => list.map((a) => a.handle);
  assert.deepEqual(handles(s.filterAccounts(accounts, templates, {})), ["Barchart", "TechDev_52", "loner"]);
  assert.deepEqual(handles(s.filterAccounts(accounts, templates, { scope: "data" })), ["Barchart"]);
  assert.deepEqual(handles(s.filterAccounts(accounts, templates, { scope: s.SCOPE_NONE })), ["loner"]);
  assert.deepEqual(handles(s.filterAccounts(accounts, templates, { query: "@tech" })), ["TechDev_52"]);
  assert.deepEqual(handles(s.filterAccounts(accounts, templates, { query: "crypto" })), ["TechDev_52"]);
  assert.deepEqual(handles(s.filterAccounts(accounts, templates, { scope: "missing" })), []);
});

test("the unfollowed scope lists tracked accounts missing from the last scan", () => {
  const followed = s.followedSet({ follows: [{ handle: "barchart" }] });
  const result = s.filterAccounts(accounts, templates, { scope: s.SCOPE_UNFOLLOWED, followed });
  assert.deepEqual(result.map((a) => a.handle), ["TechDev_52", "loner"]);
  // Without a scan there is nothing to compare against, so nothing is listed.
  assert.deepEqual(s.filterAccounts(accounts, templates, { scope: s.SCOPE_UNFOLLOWED }), []);
});

test("untrackedFollows drops tracked handles and ranks the rest by followers", () => {
  const scan = {
    follows: [
      { handle: "BARCHART", name: "Barchart", followers: 900000 },
      { handle: "small", name: "Small", followers: 12 },
      { handle: "big", name: "Big Desk", followers: 50000 },
      { handle: "unknown", name: "No Metrics", followers: null },
    ],
  };
  assert.deepEqual(s.untrackedFollows(scan, accounts).map((f) => f.handle), ["big", "small", "unknown"]);
  assert.deepEqual(s.untrackedFollows(scan, accounts, "desk").map((f) => f.handle), ["big"]);
  assert.deepEqual(s.untrackedFollows(null, accounts), []);
});

test("categoriesOf merges in-use and default categories without duplicates", () => {
  assert.deepEqual(s.categoriesOf(accounts, ["market data", "TA & Signals"]), [
    "Crypto Traders",
    "Market Data",
    "Misc",
    "TA & Signals",
  ]);
});

test("validateHandle accepts a leading @ and refuses malformed handles", () => {
  assert.deepEqual(s.validateHandle(" @Barchart "), { ok: true, handle: "Barchart" });
  assert.equal(s.validateHandle("").ok, false);
  assert.equal(s.validateHandle("has space").ok, false);
  assert.equal(s.validateHandle("waytoolonghandle1").ok, false);
});

test("compactNumber and sinceLabel format the import list", () => {
  assert.equal(s.compactNumber(950), "950");
  assert.equal(s.compactNumber(1500), "1.5K");
  assert.equal(s.compactNumber(25000), "25K");
  assert.equal(s.compactNumber(2100000), "2.1M");
  assert.equal(s.compactNumber(null), "—");
  const now = Date.parse("2026-12-18T00:00:00Z");
  assert.equal(s.sinceLabel(null, now), "never posted");
  assert.equal(s.sinceLabel("2026-12-17T12:00:00Z", now), "posted today");
  assert.equal(s.sinceLabel("2026-12-08T00:00:00Z", now), "posted 10d ago");
  assert.equal(s.sinceLabel("2023-12-18T00:00:00Z", now), "posted 3y ago");
});
