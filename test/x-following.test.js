"use strict";

// Inactive-follows scan: snowflake decoding, pagination, caching, upstream
// error mapping, and the admin-gated /api/x/following route.

const test = require("node:test");
const assert = require("node:assert");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const fs = require("node:fs");

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "md-x-following-"));
process.env.X_API_BEARER_TOKEN = "following-test-token";
process.env.ADMIN_API_KEY = "following-test-admin";
delete process.env.MARKET_DASHBOARD_LOGIN_PASSWORD;

const { XFollowingService, snowflakeTime, normalizeHandle } = require("../src/services/x-following");

const EPOCH = 1288834974657n;
function idAt(ms) {
  return String((BigInt(ms) - EPOCH) << 22n);
}

function ok(body) {
  return { ok: true, status: 200, json: async () => body };
}
function fail(status, body = {}) {
  return { ok: false, status, json: async () => body };
}

const NOW = Date.parse("2026-12-11T12:00:00Z");
const DAY = 24 * 60 * 60 * 1000;

function fakeX({ pages, calls }) {
  return async (url) => {
    calls.push(String(url));
    const target = new URL(String(url));
    if (target.pathname.startsWith("/2/users/by/username/")) {
      return ok({ data: { id: "42", username: "me", public_metrics: { following_count: 3 } } });
    }
    if (target.pathname === "/2/users/42/following") {
      const token = target.searchParams.get("pagination_token");
      return ok(pages[token || "first"]);
    }
    return fail(404);
  };
}

test("snowflakeTime decodes a post ID to its creation time", () => {
  const ms = Date.parse("2025-03-01T00:00:00Z");
  assert.strictEqual(snowflakeTime(idAt(ms)), ms);
  assert.strictEqual(snowflakeTime("not-an-id"), null);
  assert.strictEqual(snowflakeTime("12345"), null); // pre-snowflake ID
});

test("normalizeHandle accepts @handles and rejects junk", () => {
  assert.strictEqual(normalizeHandle("@Some_User"), "Some_User");
  assert.strictEqual(normalizeHandle("bad handle"), null);
  assert.strictEqual(normalizeHandle("x".repeat(16)), null);
});

test("scan pages through follows and reports each last-post time", async () => {
  const calls = [];
  const pages = {
    first: {
      data: [
        { id: "1", username: "active", name: "Active", most_recent_tweet_id: idAt(NOW - 2 * DAY), public_metrics: { followers_count: 10 } },
        { id: "2", username: "quiet", name: "Quiet", most_recent_tweet_id: idAt(NOW - 400 * DAY) },
      ],
      meta: { next_token: "p2" },
    },
    p2: { data: [{ id: "3", username: "ghost", name: "Ghost", protected: true }], meta: {} },
  };
  const service = new XFollowingService({ fetchImpl: fakeX({ pages, calls }), now: () => NOW });
  const result = await service.getFollowing("@me");

  assert.strictEqual(result.scannedCount, 3);
  assert.strictEqual(result.truncated, false);
  assert.strictEqual(result.cached, false);
  const byHandle = Object.fromEntries(result.follows.map((f) => [f.handle, f]));
  assert.strictEqual(byHandle.active.lastPostAt, new Date(NOW - 2 * DAY).toISOString());
  assert.strictEqual(byHandle.quiet.lastPostAt, new Date(NOW - 400 * DAY).toISOString());
  assert.strictEqual(byHandle.ghost.lastPostAt, null);
  assert.strictEqual(byHandle.ghost.protected, true);
  assert.ok(calls.some((url) => url.includes("most_recent_tweet_id")));

  // Second call is served from cache; refresh goes upstream again.
  const before = calls.length;
  assert.strictEqual((await service.getFollowing("ME")).cached, true);
  assert.strictEqual(calls.length, before);
  await service.getFollowing("me", { refresh: true });
  assert.ok(calls.length > before);
});

test("scan stops at the page cap and says it was truncated", async () => {
  const calls = [];
  const pages = {
    first: { data: [{ id: "1", username: "a" }], meta: { next_token: "p2" } },
    p2: { data: [{ id: "2", username: "b" }], meta: { next_token: "p3" } },
  };
  const service = new XFollowingService({ fetchImpl: fakeX({ pages, calls }), maxPages: 2 });
  const result = await service.getFollowing("me");
  assert.strictEqual(result.scannedCount, 2);
  assert.strictEqual(result.truncated, true);
});

test("a 403 from X explains the plan may lack the endpoint", async () => {
  const service = new XFollowingService({
    fetchImpl: async (url) =>
      String(url).includes("/following")
        ? fail(403, { title: "Client Forbidden" })
        : ok({ data: { id: "42", username: "me" } }),
  });
  await assert.rejects(service.getFollowing("me"), (err) => {
    assert.strictEqual(err.statusCode, 403);
    assert.match(err.message, /plan may not include the following endpoint/);
    assert.match(err.message, /Client Forbidden/);
    return true;
  });
});

test("a rejected bearer token is not reported as a 401 to the browser", async () => {
  const service = new XFollowingService({ fetchImpl: async () => fail(401) });
  await assert.rejects(service.getFollowing("me"), (err) => {
    // A 401 would make the admin-key helper re-prompt for the wrong key.
    assert.strictEqual(err.statusCode, 502);
    assert.match(err.message, /bearer token/);
    return true;
  });
});

test("route is admin-gated and returns the scan", async (t) => {
  const { createApp } = require("../src/app");
  const originalFetch = global.fetch;
  const server = http.createServer(createApp());
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(() => {
    global.fetch = originalFetch;
    server.close();
  });

  const calls = [];
  const upstream = fakeX({
    calls,
    pages: { first: { data: [{ id: "9", username: "old", most_recent_tweet_id: idAt(Date.now() - 200 * DAY) }], meta: {} } },
  });
  global.fetch = async (url, init) => (String(url).startsWith(base) ? originalFetch(url, init) : upstream(url));

  const anonymous = await originalFetch(`${base}/api/x/following?handle=me`);
  assert.strictEqual(anonymous.status, 401);
  assert.strictEqual(calls.length, 0, "no X credits spent for an anonymous caller");

  const headers = { "x-admin-key": "following-test-admin" };
  const bad = await originalFetch(`${base}/api/x/following?handle=bad%20handle`, { headers });
  assert.strictEqual(bad.status, 400);

  const res = await originalFetch(`${base}/api/x/following?handle=me`, { headers });
  assert.strictEqual(res.status, 200);
  const body = await res.json();
  assert.strictEqual(body.handle, "me");
  assert.strictEqual(body.follows[0].handle, "old");
  assert.ok(body.follows[0].lastPostAt);
});

test("browser filter keeps accounts past the window and sorts the quietest first", () => {
  const { inactiveRows } = require("../public/assets/js/x-following.js");
  const follows = [
    { handle: "fresh", lastPostAt: new Date(NOW - 5 * DAY).toISOString() },
    { handle: "stale", lastPostAt: new Date(NOW - 100 * DAY).toISOString() },
    { handle: "ancient", lastPostAt: new Date(NOW - 900 * DAY).toISOString() },
    { handle: "never", lastPostAt: null },
  ];
  const withNever = inactiveRows(follows, { now: NOW, minDays: 90, includeNever: true });
  assert.deepStrictEqual(withNever.map((r) => r.handle), ["never", "ancient", "stale"]);
  assert.strictEqual(withNever[2].silent, 100);

  const withoutNever = inactiveRows(follows, { now: NOW, minDays: 365, includeNever: false });
  assert.deepStrictEqual(withoutNever.map((r) => r.handle), ["ancient"]);
});

test("CSV export neutralises spreadsheet formulas in display names", () => {
  const { toCsv } = require("../public/assets/js/x-following.js");
  const csv = toCsv([{ handle: "a", name: "=HYPERLINK(\"x\")", lastPostAt: null, silent: null, followers: 3 }]);
  const line = csv.split("\n")[1];
  assert.match(line, /^a,"'=HYPERLINK\(""x""\)",never,,3,no,https:\/\/x\.com\/a$/);
});

test("browser filter supports multi-year windows", () => {
  const { inactiveRows } = require("../public/assets/js/x-following.js");
  const follows = [
    { handle: "two", lastPostAt: new Date(NOW - 800 * DAY).toISOString() },
    { handle: "six", lastPostAt: new Date(NOW - 6 * 365 * DAY).toISOString() },
  ];
  assert.deepStrictEqual(inactiveRows(follows, { now: NOW, minDays: 1825 }).map((r) => r.handle), ["six"]);
  // Out-of-range input is clamped, not reset to the 90-day default.
  assert.deepStrictEqual(inactiveRows(follows, { now: NOW, minDays: 99999 }).map((r) => r.handle), []);
});

test("window label reads whole years as years", () => {
  const { windowLabel } = require("../public/assets/js/x-following.js");
  assert.strictEqual(windowLabel(1825), "5 years");
  assert.strictEqual(windowLabel(365), "1 year");
  assert.strictEqual(windowLabel(90), "90 days");
  assert.strictEqual(windowLabel(400), "400 days");
});

test("ranking view lists every follow by follower count, fewest first", () => {
  const { rankedRows, followerStats } = require("../public/assets/js/x-following.js");
  const follows = [
    { handle: "big", followers: 450000, lastPostAt: new Date(NOW - DAY).toISOString() },
    { handle: "tiny", followers: 12, lastPostAt: null },
    { handle: "mid", followers: 2300, lastPostAt: new Date(NOW - 400 * DAY).toISOString() },
  ];
  // Active and inactive accounts alike: the ranking is not filtered by silence.
  assert.deepStrictEqual(rankedRows(follows, { now: NOW }).map((r) => r.handle), ["tiny", "mid", "big"]);
  assert.deepStrictEqual(
    rankedRows(follows, { now: NOW, sort: { key: "followers", dir: "desc" } }).map((r) => r.handle),
    ["big", "mid", "tiny"],
  );
  assert.deepStrictEqual(followerStats(follows), { median: 2300, under1k: 1, under100: 1 });
  assert.deepStrictEqual(followerStats([]), { median: null, under1k: 0, under100: 0 });
});
