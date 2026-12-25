"use strict";

// Boots the real app and checks the /api/x/accounts freshness contract: that
// a total X outage is reported as an outage rather than as an empty feed,
// that a healthy refresh reports itself live, and that the admin diagnostics
// expose provider health without leaking the credential.

const test = require("node:test");
const assert = require("node:assert");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const fs = require("node:fs");

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "md-x-feed-"));
process.env.X_API_BEARER_TOKEN = "route-test-token";
process.env.ADMIN_API_KEY = "route-test-admin";
delete process.env.MARKET_DASHBOARD_LOGIN_PASSWORD;

const { createApp } = require("../src/app");
const { X_ACCOUNTS } = require("../src/config/x-accounts");

const originalFetch = global.fetch;
let server;
let base;

// Every handle gets one recent post, so a healthy refresh is unambiguous.
function healthySearchResponse() {
  const createdAt = new Date(Date.now() - 30 * 60 * 1000).toISOString();
  const users = X_ACCOUNTS.map((account, index) => ({
    id: `u${index}`,
    username: account.handle,
  }));
  const tweets = X_ACCOUNTS.map((account, index) => ({
    id: `${1000 + index}`,
    text: `post from ${account.handle}`,
    author_id: `u${index}`,
    created_at: createdAt,
  }));
  return { ok: true, status: 200, json: async () => ({ data: tweets, includes: { users }, meta: {} }) };
}

function failure(status) {
  return { ok: false, status, json: async () => ({}), text: async () => "" };
}

// Only upstream calls are mocked — requests the test itself makes to the
// local server have to reach it.
function mockUpstream(handler) {
  global.fetch = async (url, init) => {
    const target = String(url);
    if (target.startsWith(base)) return originalFetch(url, init);
    return handler(target);
  };
}

function getJson(pathname, headers = {}) {
  return originalFetch(`${base}${pathname}`, { headers }).then(async (res) => ({
    status: res.status,
    body: await res.json(),
  }));
}

test.before(async () => {
  server = http.createServer(createApp());
  await new Promise((resolve) => server.listen(0, resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  global.fetch = originalFetch;
  await new Promise((resolve) => server.close(resolve));
});

test("the admin health check leaves an empty feed cache untouched", async () => {
  let upstreamCalls = 0;
  mockUpstream(() => {
    upstreamCalls += 1;
    return failure(500);
  });
  assert.equal((await getJson("/api/x/accounts/status")).status, 401);
  const { status, body } = await getJson("/api/x/accounts/status", ADMIN);
  assert.equal(status, 200);
  assert.equal(body.accounts.length, X_ACCOUNTS.length);
  assert.ok(body.accounts.every((account) => account.dataState === "unchecked" && !account.lastCheckedAt));
  assert.equal(body.lastCheckedAt, null);
  assert.equal(upstreamCalls, 0);
});

// Runs first, while nothing is cached: a rejected credential must surface as
// an outage. This is the case that used to reach the browser as `posts: []`.
test("a total X outage is reported as unavailable, not as an empty feed", async () => {
  mockUpstream(() => failure(401));

  const { status, body } = await getJson("/api/x/accounts");

  assert.equal(status, 200, "the page still renders; the payload carries the bad news");
  assert.equal(body.status, "unavailable");
  assert.equal(body.posts.length, 0);
  assert.equal(body.failedFeeds.length, X_ACCOUNTS.length);
  assert.ok(body.generatedAt, "the response says when it was generated");
  assert.equal(body.mostRecentSuccessfulFetchAt, null, "nothing has ever been fetched successfully");
  assert.equal(body.oldestSuccessfulFetchAt, null);

  const account = body.accounts[0];
  assert.equal(account.dataState, "unavailable");
  assert.ok(account.lastCheckedAt, "an account reports being checked even when the check failed");
  assert.equal(account.lastSuccessfulFetchAt, null);

  assert.equal(body.providers.official.open, true, "the breaker is reported to the client");
  assert.equal(body.providers.official.state, "auth_failed");

  const saved = await getJson("/api/x/accounts/status", ADMIN);
  assert.equal(saved.body.accounts[0].dataState, "unavailable");
  assert.equal(saved.body.accounts[0].lastCheckedAt, account.lastCheckedAt);
  assert.equal(saved.body.providers.official.state, "auth_failed");
});

test("diagnostics report provider health and cache persistence without leaking the token", async () => {
  const { status, body } = await getJson("/api/x/diagnostics", { "x-admin-key": "route-test-admin" });

  assert.equal(status, 200);
  assert.equal(body.providers.official.configured, true);
  assert.equal(body.cache.persistent, true);
  assert.ok(body.cache.file.endsWith("x-feed-cache.json"));
  assert.equal(body.cache.storageSource, "data-dir", "DATA_DIR is what chose the directory");
  assert.equal(body.cache.explicitDataDirConfigured, true);
  assert.ok("loadState" in body.cache, "a corrupt cache file must be distinguishable from an empty one");

  const serialized = JSON.stringify(body);
  assert.ok(!serialized.includes("route-test-token"), "the bearer token must never appear in diagnostics");
});

test("diagnostics are admin-gated", async () => {
  const { status } = await getJson("/api/x/diagnostics");
  assert.equal(status, 401);
});

test("a repaired credential recovers once the circuits are reset", async () => {
  mockUpstream(() => healthySearchResponse());

  const reset = await originalFetch(`${base}/api/x/diagnostics/reset-circuits`, {
    method: "POST",
    headers: { "x-admin-key": "route-test-admin" },
  });
  assert.equal(reset.status, 200);

  const { body } = await getJson("/api/x/accounts");

  assert.equal(body.status, "live");
  assert.equal(body.counts.live, X_ACCOUNTS.length);
  assert.equal(body.posts.length, X_ACCOUNTS.length);
  assert.ok(body.mostRecentSuccessfulFetchAt, "a successful refresh is timestamped");
  assert.ok(
    body.oldestSuccessfulFetchAt,
    "the conservative aggregate is exposed for banners that must not overstate",
  );
  assert.ok(
    new Date(body.oldestSuccessfulFetchAt) <= new Date(body.mostRecentSuccessfulFetchAt),
    "oldest confirmation cannot be newer than the most recent one",
  );

  const account = body.accounts[0];
  assert.equal(account.provider, "x-api");
  assert.equal(account.providerState, "ok");
  assert.equal(account.stale, false);
  assert.ok(account.newestPostAt, "content age is reported separately from data freshness");

  const saved = await getJson("/api/x/accounts/status", ADMIN);
  assert.equal(saved.body.lastCheckedAt, body.lastCheckedAt);
  assert.ok(saved.body.accounts.every((entry) => entry.dataState === "live" && !("posts" in entry)));
});

test("expired feeds are reported as stale without refreshing X", async (t) => {
  const later = Date.now() + 16 * 60 * 1000;
  t.mock.method(Date, "now", () => later);
  let upstreamCalls = 0;
  mockUpstream(() => {
    upstreamCalls += 1;
    return failure(500);
  });
  const { status, body } = await getJson("/api/x/accounts/status", ADMIN);
  assert.equal(status, 200);
  assert.ok(body.accounts.every((account) => account.dataState === "stale" && account.lastSuccessfulFetchAt));
  assert.ok(Date.parse(body.lastCheckedAt) < later);
  assert.equal(upstreamCalls, 0);
});


/* ── Tracked-account management ────────────────────────────────────────── */

function send(pathname, method, body, headers = {}) {
  return originalFetch(`${base}${pathname}`, {
    method,
    headers: Object.assign({ "Content-Type": "application/json" }, headers),
    body: body === undefined ? undefined : JSON.stringify(body),
  }).then(async (res) => ({ status: res.status, body: await res.json().catch(() => null) }));
}

const ADMIN = { "x-admin-key": "route-test-admin" };

test("the tracked list is readable and seeded from the static config", async () => {
  const { status, body } = await getJson("/api/x/accounts/config");

  assert.equal(status, 200);
  assert.equal(body.accounts.length, X_ACCOUNTS.length);
  assert.ok(body.categories.includes("Crypto Traders"));
  assert.equal(body.registry.loadState, "loaded");
});

test("templates are public, default to markets, and mutations are admin-gated", async () => {
  const listed = await getJson("/api/x/templates");
  assert.equal(listed.status, 200);
  assert.equal(listed.body.defaultTemplateId, "markets");
  assert.equal(listed.body.templates[0].name, "Crypto & Stocks");
  assert.equal(listed.body.templates[0].handles.length, X_ACCOUNTS.length);

  const rejected = await send("/api/x/templates", "POST", {
    id: "wars", name: "Wars & Geopolitics", handles: [],
  });
  assert.equal(rejected.status, 401);

  const unknownAccount = await send("/api/x/templates", "POST", {
    id: "invalid-template",
    name: "Invalid",
    handles: ["nottracked"],
  }, ADMIN);
  assert.equal(unknownAccount.status, 400);
});

test("a template scopes accounts, posts, counts and failures", async () => {
  mockUpstream(() => healthySearchResponse());
  const created = await send(
    "/api/x/templates",
    "POST",
    { id: "tech", name: "Tech & AI", accent: "tech", handles: ["TechDev_52"] },
    ADMIN,
  );
  assert.equal(created.status, 201);

  const scoped = await getJson("/api/x/accounts?template=tech");
  assert.equal(scoped.status, 200);
  assert.equal(scoped.body.template.id, "tech");
  assert.equal(scoped.body.accounts.length, 1);
  assert.equal(scoped.body.accounts[0].handle, "TechDev_52");
  // The account's own category travels with it as metadata; the template has
  // no section to override it with, and the sidebar renders a flat list.
  assert.equal(scoped.body.accounts[0].category, "Crypto Traders");
  assert.equal(scoped.body.posts.length, 1);
  // A post card is tagged with the theme it is shown under.
  assert.equal(scoped.body.posts[0].category, "Tech & AI");
  assert.equal(Object.values(scoped.body.counts).reduce((sum, count) => sum + count, 0), 1);
  assert.ok(scoped.body.failedFeeds.every((account) => account.handle === "TechDev_52"));

  const missing = await getJson("/api/x/accounts?template=does-not-exist");
  assert.equal(missing.status, 404);
});

test("template duplicate, update, reorder, and safe delete APIs persist", async () => {
  const duplicate = await send("/api/x/templates/tech/duplicate", "POST", { id: "wars", name: "Wars" }, ADMIN);
  assert.equal(duplicate.status, 201);
  assert.equal(duplicate.body.template.id, "wars");

  const updated = await send("/api/x/templates/wars", "PUT", {
    name: "Wars & Geopolitics",
    description: "Conflict intelligence",
    accent: "world",
    handles: ["Barchart"],
  }, ADMIN);
  assert.equal(updated.status, 200);
  assert.equal(updated.body.template.name, "Wars & Geopolitics");

  const ids = updated.body.templates.map((template) => template.id).reverse();
  const reordered = await send("/api/x/templates/order", "PUT", { ids }, ADMIN);
  assert.equal(reordered.status, 200);
  assert.deepEqual(reordered.body.templates.map((template) => template.id), ids);

  const removed = await send("/api/x/templates/wars", "DELETE", undefined, ADMIN);
  assert.equal(removed.status, 200);
  assert.ok(!removed.body.templates.some((template) => template.id === "wars"));

  const protectedDefault = await send("/api/x/templates/markets", "DELETE", undefined, ADMIN);
  assert.equal(protectedDefault.status, 400);
});

test("a template payload naming one account twice is refused with a 409", async () => {
  const duplicateMembership = await send("/api/x/templates", "POST", {
    id: "doubled",
    name: "Doubled",
    handles: ["Barchart", "@barchart"],
  }, ADMIN);

  assert.equal(duplicateMembership.status, 409);
  assert.match(duplicateMembership.body.error, /already in this template/);

  const listed = await getJson("/api/x/templates");
  assert.ok(
    !listed.body.templates.some((template) => template.id === "doubled"),
    "the refused template was not half-saved",
  );
});

test("adding and deleting an account requires the admin key", async () => {
  const add = await send("/api/x/accounts/config", "POST", { handle: "temp1", category: "Market Data" });
  assert.equal(add.status, 401, "an unauthenticated add is rejected");

  const remove = await send("/api/x/accounts/config/Barchart", "DELETE");
  assert.equal(remove.status, 401, "an unauthenticated delete is rejected");

  const { body } = await getJson("/api/x/accounts/config");
  assert.equal(body.accounts.length, X_ACCOUNTS.length, "neither rejected call changed anything");
});

test("an added account appears in the feed, and a deleted one disappears from it", async () => {
  mockUpstream(() => healthySearchResponse());

  const added = await send(
    "/api/x/accounts/config",
    "POST",
    { handle: "@tempaccount", label: "Temp", category: "Crypto Traders" },
    ADMIN,
  );
  assert.equal(added.status, 201);
  assert.equal(added.body.added.handle, "tempaccount", "the leading @ is normalized server-side");

  const withAccount = await getJson("/api/x/accounts");
  assert.ok(
    withAccount.body.accounts.some((a) => a.handle === "tempaccount"),
    "the feed reads the registry per request, not a list captured at boot",
  );

  const duplicate = await send(
    "/api/x/accounts/config",
    "POST",
    { handle: "TEMPACCOUNT", category: "Market Data" },
    ADMIN,
  );
  assert.equal(duplicate.status, 409, "duplicates are rejected case-insensitively");

  const malformed = await send(
    "/api/x/accounts/config",
    "POST",
    { handle: "not a handle", category: "Market Data" },
    ADMIN,
  );
  assert.equal(malformed.status, 400);

  const removed = await send("/api/x/accounts/config/tempaccount", "DELETE", undefined, ADMIN);
  assert.equal(removed.status, 200);

  const after = await getJson("/api/x/accounts");
  assert.ok(
    !after.body.accounts.some((a) => a.handle === "tempaccount"),
    "a deleted account must not survive in the feed",
  );
});

test("an account's label and category can be edited, with the admin key", async () => {
  const anonymous = await send("/api/x/accounts/config/Barchart", "PATCH", { label: "Nope" });
  assert.equal(anonymous.status, 401, "an unauthenticated edit is rejected");

  const edited = await send(
    "/api/x/accounts/config/barchart",
    "PATCH",
    { label: "Barchart Feed", category: "Data Feeds" },
    ADMIN,
  );
  assert.equal(edited.status, 200);
  assert.equal(edited.body.updated.handle, "Barchart");
  assert.equal(edited.body.updated.label, "Barchart Feed");
  assert.equal(edited.body.updated.category, "Data Feeds");
  const listed = edited.body.accounts.find((a) => a.handle === "Barchart");
  assert.equal(listed.category, "Data Feeds", "the response carries the updated list");

  const blank = await send("/api/x/accounts/config/Barchart", "PATCH", { category: "" }, ADMIN);
  assert.equal(blank.status, 400);
  const missing = await send("/api/x/accounts/config/not_tracked_1", "PATCH", { label: "x" }, ADMIN);
  assert.equal(missing.status, 404);

  // Restore, so later tests see the seed as shipped.
  await send("/api/x/accounts/config/Barchart", "PATCH", { label: "Barchart", category: "Market Data" }, ADMIN);
});

// The account panel on the page is scoped to the theme selected in the
// switcher, so these are the endpoints behind "manage the accounts this filter
// shows". Before them, every add went into the default template: an account
// added while the Conspiracy filter was selected was tracked, fetched, and
// invisible in the feed that was on screen.

test("an account added under a theme joins that theme's feed, not the default one", async () => {
  mockUpstream(() => healthySearchResponse());

  const added = await send(
    "/api/x/accounts/config",
    "POST",
    { handle: "@themedaccount", label: "Themed", category: "Deep State", template: "conspiracy" },
    ADMIN,
  );
  assert.equal(added.status, 201);

  const conspiracy = await getJson("/api/x/accounts?template=conspiracy");
  assert.ok(
    conspiracy.body.accounts.some((a) => a.handle === "themedaccount"),
    "the account must appear in the feed that was on screen when it was added",
  );
  const markets = await getJson("/api/x/accounts?template=markets");
  assert.ok(
    !markets.body.accounts.some((a) => a.handle === "themedaccount"),
    "and must not be dropped into the default theme instead",
  );

  await send("/api/x/accounts/config/themedaccount", "DELETE", undefined, ADMIN);
});

test("an add naming no theme still lands in the default one", async () => {
  mockUpstream(() => healthySearchResponse());

  // The pre-existing contract: the page always names a theme now, but the
  // endpoint is public API and a body without one must keep working.
  const added = await send(
    "/api/x/accounts/config",
    "POST",
    { handle: "defaultbound", category: "Crypto Traders" },
    ADMIN,
  );
  assert.equal(added.status, 201);
  assert.ok(
    added.body.templates.some((t) => t.id === "markets"
      && t.handles.includes("defaultbound")),
    "the response carries the templates, so the panel can see where it landed",
  );

  await send("/api/x/accounts/config/defaultbound", "DELETE", undefined, ADMIN);
});

test("an already-tracked account can be pulled into a theme without being re-added", async () => {
  mockUpstream(() => healthySearchResponse());

  // Barchart is tracked and seeded into markets. From the Conspiracy filter it
  // used to be a dead end: the add was refused as a duplicate, and there was
  // no way to put it in the theme being viewed.
  const joined = await send(
    "/api/x/templates/conspiracy/accounts",
    "POST",
    { handle: "@Barchart" },
    ADMIN,
  );
  assert.equal(joined.status, 201);
  assert.equal(joined.body.added, true);
  assert.ok(joined.body.template.handles.includes("Barchart"));

  const feed = await getJson("/api/x/accounts?template=conspiracy");
  const row = feed.body.accounts.find((a) => a.handle === "Barchart");
  assert.ok(row, "the theme's feed now fetches it");

  // Idempotent rather than an error: one handle, one membership.
  const again = await send(
    "/api/x/templates/conspiracy/accounts",
    "POST",
    { handle: "barchart" },
    ADMIN,
  );
  assert.equal(again.status, 200);
  assert.equal(again.body.added, false);

  const removed = await send(
    "/api/x/templates/conspiracy/accounts/Barchart",
    "DELETE",
    undefined,
    ADMIN,
  );
  assert.equal(removed.status, 200);
  assert.equal(removed.body.removed, true);

  // The narrow removal must not untrack the account or empty the theme it
  // came from.
  const config = await getJson("/api/x/accounts/config");
  assert.ok(
    config.body.accounts.some((a) => a.handle === "Barchart"),
    "removing a membership is not deleting the account",
  );
  const stillMarkets = await getJson("/api/x/accounts?template=markets");
  assert.ok(stillMarkets.body.accounts.some((a) => a.handle === "Barchart"));
});

test("an add naming a theme that does not exist is refused before anything is written", async () => {
  const bad = await send(
    "/api/x/accounts/config",
    "POST",
    { handle: "orphanaccount", category: "Crypto Traders", template: "no-such-theme" },
    ADMIN,
  );
  assert.equal(bad.status, 404);

  // The membership is written by a hook whose failure is only logged, so
  // without the up-front check this account would be tracked and in no theme
  // — invisible in every filter, which is the bug being fixed.
  const config = await getJson("/api/x/accounts/config");
  assert.equal(
    config.body.accounts.some((a) => a.handle === "orphanaccount"),
    false,
    "a rejected add must not leave the account behind",
  );
});

test("membership endpoints refuse untracked handles and unknown themes", async () => {
  const untracked = await send(
    "/api/x/templates/conspiracy/accounts",
    "POST",
    { handle: "neverheardofthis" },
    ADMIN,
  );
  assert.equal(untracked.status, 400, "a template must not reference an untracked account");

  const noTheme = await send(
    "/api/x/templates/no-such-theme/accounts",
    "POST",
    { handle: "Barchart" },
    ADMIN,
  );
  assert.equal(noTheme.status, 404);

  const noHandle = await send(
    "/api/x/templates/conspiracy/accounts",
    "POST",
    {},
    ADMIN,
  );
  assert.equal(noHandle.status, 400);
});

test("membership changes are admin-gated like every other mutation", async () => {
  const add = await send(
    "/api/x/templates/conspiracy/accounts",
    "POST",
    { handle: "Barchart" },
  );
  assert.equal(add.status, 401);

  const remove = await send(
    "/api/x/templates/conspiracy/accounts/Barchart",
    "DELETE",
  );
  assert.equal(remove.status, 401);
});

test("diagnostics report registry health alongside provider health", async () => {
  const { body } = await getJson("/api/x/diagnostics", ADMIN);
  assert.ok(body.registry.file.endsWith("x-accounts.json"));
  assert.equal(body.registry.loadState, "loaded");
});

// Main Hub's "AI on X" list lives in Main Hub, not here: /api/x/handles reads
// posts for the handles it names without tracking them.
test("handles feed reads named handles without touching the tracked registry", async () => {
  const createdAt = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  mockUpstream(() => ({
    ok: true,
    status: 200,
    json: async () => ({
      data: [
        { id: "9001", text: "a new model", author_id: "h1", created_at: createdAt },
        { id: "9002", text: "new research", author_id: "h2", created_at: createdAt },
      ],
      includes: { users: [{ id: "h1", username: "OpenAI" }, { id: "h2", username: "AnthropicAI" }] },
      meta: {},
    }),
  }));
  const before = (await getJson("/api/x/accounts/config")).body.accounts.map((a) => a.handle);

  const { status, body } = await getJson("/api/x/handles?handles=OpenAI,@AnthropicAI,openai", {
    "x-admin-key": "route-test-admin",
  });
  assert.equal(status, 200);
  assert.deepEqual(body.posts.map((post) => post.handle).sort(), ["AnthropicAI", "OpenAI"]);
  assert.ok(body.posts.every((post) => post.id && post.text));
  assert.ok(["live", "degraded", "stale", "unavailable"].includes(body.status));
  assert.equal(body.template, undefined);

  const after = (await getJson("/api/x/accounts/config")).body.accounts.map((a) => a.handle);
  assert.deepEqual(after, before, "reading a handle never tracks it");
});

test("handles feed is admin-gated and validates what it is asked for", async () => {
  assert.equal((await getJson("/api/x/handles?handles=OpenAI")).status, 401);
  const admin = { "x-admin-key": "route-test-admin" };
  assert.equal((await getJson("/api/x/handles", admin)).status, 400);
  assert.equal((await getJson("/api/x/handles?handles=not%20a%20handle", admin)).status, 400);
  const many = Array.from({ length: 26 }, (_, i) => `h${i}`).join(",");
  assert.equal((await getJson(`/api/x/handles?handles=${many}`, admin)).status, 400);
});
