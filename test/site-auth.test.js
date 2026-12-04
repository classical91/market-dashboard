"use strict";

const test = require("node:test");
const assert = require("node:assert");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const fs = require("node:fs");
const { randomBytes } = require("node:crypto");

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "md-site-auth-"));
process.env.MARKET_DASHBOARD_LOGIN_PASSWORD = "owner-password";
process.env.ALPHA_TEAM_ACCESS_CODE = "alpha-password";
delete process.env.ADMIN_API_KEY;
delete process.env.TELEGRAM_BOT_TOKEN;
delete process.env.TELEGRAM_CHAT_IDS;

const { createApp } = require("../src/app");
const { createSiteAuth, encodeSession, decodeSession } = require("../src/middleware/site-auth");

let server;
let base;

function cookieFrom(res) {
  return String(res.headers.get("set-cookie") || "").split(";")[0];
}

async function login(password, returnTo = "/") {
  const res = await fetch(`${base}/auth/login`, {
    method: "POST",
    redirect: "manual",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ password, returnTo }).toString(),
  });
  return { res, cookie: cookieFrom(res) };
}

test.before(async () => {
  server = http.createServer(createApp());
  await new Promise((resolve) => server.listen(0, resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => new Promise((resolve) => server.close(resolve)));

test("site login redirects anonymous page requests", async () => {
  const res = await fetch(`${base}/`, { redirect: "manual" });
  assert.equal(res.status, 302);
  assert.match(res.headers.get("location"), /^\/login\?returnTo=/);
});

test("deployment site auth fails closed without credentials or a dedicated signing secret", (t) => {
  const previous = process.env.RAILWAY_ENVIRONMENT_ID;
  process.env.RAILWAY_ENVIRONMENT_ID = "test";
  t.after(() => {
    if (previous === undefined) delete process.env.RAILWAY_ENVIRONMENT_ID;
    else process.env.RAILWAY_ENVIRONMENT_ID = previous;
  });

  const sessionSecret = randomBytes(32).toString("hex");
  for (const config of [
    {},
    { sessionSecret },
    { sitePassword: "test-owner" },
    { sitePassword: "test-owner", sessionSecret: "short-secret" },
    { sitePassword: sessionSecret, sessionSecret },
  ]) {
    const auth = createSiteAuth(config);
    const req = { method: "GET", path: "/api/watchlist", headers: {}, get: () => undefined };
    const res = {
      setHeader() {},
      status(code) { this.statusCode = code; return this; },
      json() {},
    };
    auth.requireAccess(req, res, () => assert.fail("private route was allowed"));
    assert.equal(res.statusCode, 503);
    assert.equal(encodeSession("owner", config), "");
    auth.requireAccess({ ...req, path: "/api/health" }, res, () => { res.statusCode = 200; });
    assert.equal(res.statusCode, 200);
  }

  const config = { sitePassword: "test-owner", sessionSecret };
  const cookie = encodeSession("owner", config);
  assert.equal(decodeSession(cookie, config).role, "owner");
  assert.equal(decodeSession(cookie, { ...config, sitePassword: "rotated-login" }), null);
  assert.equal(decodeSession(cookie, { ...config, sessionSecret: randomBytes(32).toString("hex") }), null);
});

test("sidebar session status is public and reports the active role", async () => {
  const anonymous = await fetch(`${base}/api/auth/session`);
  assert.equal(anonymous.status, 200);
  assert.deepEqual(await anonymous.json(), {
    enabled: true,
    authenticated: false,
    role: null,
    identifier: null,
  });

  const { cookie } = await login("owner-password");
  const authenticated = await fetch(`${base}/api/auth/session`, { headers: { cookie } });
  assert.equal(authenticated.status, 200);
  assert.deepEqual(await authenticated.json(), {
    enabled: true,
    authenticated: true,
    role: "owner",
    identifier: null,
  });
});

test("JSON logout clears the shared dashboard session", async () => {
  const { cookie } = await login("owner-password");
  const logout = await fetch(`${base}/auth/logout`, {
    method: "POST",
    redirect: "manual",
    headers: { accept: "application/json", cookie },
  });
  assert.equal(logout.status, 204);
  assert.match(logout.headers.get("set-cookie"), /^market_dashboard_session=;/);
});

test("owner password unlocks the whole dashboard", async () => {
  const { res: loginRes, cookie } = await login("owner-password", "/settings.html");
  assert.equal(loginRes.status, 303);
  assert.equal(loginRes.headers.get("location"), "/settings.html");
  assert.match(cookie, /^market_dashboard_session=/);

  const page = await fetch(`${base}/settings.html`, { headers: { cookie } });
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Settings/i);
});

test("alpha password unlocks only alpha review pages and read-only alpha data", async () => {
  const { res: loginRes, cookie } = await login("alpha-password", "/signal-screener.html?view=alpha");
  assert.equal(loginRes.status, 303);
  assert.equal(loginRes.headers.get("location"), "/signal-screener.html?view=alpha");
  assert.match(cookie, /^market_dashboard_session=/);

  const alphaPage = await fetch(`${base}/signal-screener.html?view=alpha`, { headers: { cookie } });
  assert.equal(alphaPage.status, 200);

  const alphaData = await fetch(`${base}/api/signal-screener?symbols=BTCUSDT&interval=4h`, { headers: { cookie } });
  assert.equal(alphaData.status, 200);

  const blockedPage = await fetch(`${base}/settings.html`, { redirect: "manual", headers: { cookie } });
  assert.equal(blockedPage.status, 302);
  assert.match(blockedPage.headers.get("location"), /^\/login\?returnTo=/);

  const blockedWrite = await fetch(`${base}/api/watchlist`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ symbol: "BTCUSDT", interval: "4h" }),
  });
  assert.equal(blockedWrite.status, 403);
});

// The TraderClaw agent polls GET /api/decision with an API client, not a
// browser, so it has no session cookie. Site auth used to answer 401 before
// the decision router ran, which is the exact failure these assertions pin.
test("anonymous machine callers can read GET /api/decision", async () => {
  const res = await fetch(`${base}/api/decision?interval=4h`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.interval, "4h");
  assert.ok(body.regime, "decision payload must carry a regime block");
});

test("the public decision bypass does not open the rest of the namespace", async () => {
  const journal = await fetch(`${base}/api/decision/journal`);
  assert.equal(journal.status, 401);

  const write = await fetch(`${base}/api/decision/journal`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ symbol: "BTCUSDT" }),
  });
  assert.equal(write.status, 401);

  // Writing *to* the public path must not inherit the read bypass either.
  const post = await fetch(`${base}/api/decision`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  });
  assert.equal(post.status, 401);
});

test("Trading Lab and admin surfaces stay closed to anonymous callers", async () => {
  const paperTrade = await fetch(`${base}/api/trading-lab/paper/trades`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  });
  assert.equal(paperTrade.status, 401);

  const settings = await fetch(`${base}/api/watchlist`);
  assert.equal(settings.status, 401);
});

// ADMIN_API_KEY is unset in this file, so the Trading Lab machine-read
// exemption must not fire: an x-admin-key header is worthless against a deploy
// that never configured a key. Positive assertions for a keyed deploy live in
// test/trading-lab-machine-read.test.js.
test("the Trading Lab machine-read exemption fails closed without ADMIN_API_KEY", async () => {
  const targets = [
    "/api/trading-lab/pipeline",
    "/api/trading-lab/strategy-accounts",
    "/api/trading-lab/strategy-accounts/mindset_v1",
    "/api/trading-lab/signal-actions",
  ];
  for (const target of targets) {
    const anonymous = await fetch(`${base}${target}`);
    assert.equal(anonymous.status, 401, `${target} must stay closed to anonymous callers`);

    const keyed = await fetch(`${base}${target}`, { headers: { "x-admin-key": "any-key" } });
    assert.equal(keyed.status, 401, `${target} must not open when no admin key is configured`);
  }

  const { cookie } = await login("owner-password", "/");
  const owner = await fetch(`${base}/api/trading-lab/pipeline`, { headers: { cookie } });
  assert.equal(owner.status, 200, "the owner session still reads the pipeline view");
});

test("journal reads need an owner session, not just any session", async () => {
  const { cookie: alphaCookie } = await login("alpha-password", "/signal-screener.html?view=alpha");
  const alphaJournal = await fetch(`${base}/api/decision/journal`, { headers: { cookie: alphaCookie } });
  assert.equal(alphaJournal.status, 403);

  const { cookie: ownerCookie } = await login("owner-password", "/");
  const ownerJournal = await fetch(`${base}/api/decision/journal`, { headers: { cookie: ownerCookie } });
  assert.equal(ownerJournal.status, 200);
  const body = await ownerJournal.json();
  assert.ok(Array.isArray(body.items));
});

// ADMIN_API_KEY is unset in this file, so journal mutation is disabled outright
// (503) rather than merely unauthorized — the owner cookie must not be a way
// around the admin key.
test("owner session alone cannot write the journal without ADMIN_API_KEY", async () => {
  const { cookie } = await login("owner-password", "/");
  const res = await fetch(`${base}/api/decision/journal`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ symbol: "BTCUSDT", direction: "long" }),
  });
  assert.equal(res.status, 503);
});

test("owner session can manage X templates without entering a second admin key", async () => {
  const { cookie } = await login("owner-password", "/x-intelligence.html");
  const res = await fetch(`${base}/api/x/templates`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({
      id: "owner-session-template",
      name: "Owner Session Template",
      sections: [],
      memberships: [],
    }),
  });

  assert.equal(res.status, 201);
  const body = await res.json();
  assert.equal(body.template.id, "owner-session-template");
});

test("alpha session cannot manage X templates", async () => {
  const { cookie } = await login("alpha-password", "/signal-screener.html?view=alpha");
  const res = await fetch(`${base}/api/x/templates`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({
      id: "alpha-template",
      name: "Alpha Template",
      sections: [],
      memberships: [],
    }),
  });

  assert.equal(res.status, 403);
});

test("wrong password stays on login", async () => {
  const { res } = await login("wrong-password", "/");
  assert.equal(res.status, 401);
  assert.match(await res.text(), /Password was not accepted/);
});

test("random-topic link redirects owners to a random concept page and stays behind login", async () => {
  const { ALL_GLOSSARY } = require("../public/assets/js/indicators.js");
  const ids = new Set(ALL_GLOSSARY.map((entry) => entry.id));

  const anonymous = await fetch(`${base}/random-topic`, { redirect: "manual" });
  assert.notStrictEqual(anonymous.headers.get("location") || "", "");
  assert.doesNotMatch(anonymous.headers.get("location"), /concept\.html/);

  const { cookie } = await login("owner-password");
  for (const target of ["/random-topic", "/concept/random"]) {
    const res = await fetch(`${base}${target}`, { redirect: "manual", headers: { cookie } });
    assert.strictEqual(res.status, 302);
    assert.strictEqual(res.headers.get("cache-control"), "no-store");
    const location = new URL(res.headers.get("location"), base);
    assert.strictEqual(location.pathname, "/concept.html");
    assert.ok(ids.has(location.searchParams.get("id")));
  }
});
