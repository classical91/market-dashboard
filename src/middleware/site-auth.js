"use strict";

const crypto = require("crypto");
const { isLedgerRequest, isLedgerParamRequest } = require("./ledger-auth");
const { isApproverRequest } = require("./approver-auth");
const { isAdminRequest } = require("./admin-auth");

const COOKIE_NAME = "market_dashboard_session";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
// Alpha Team is a read-only review role: the shared screener pages and the
// read APIs behind them, and nothing else. The Signal Screener's two halves
// are now two pages, so both are listed; /signal-screener.html stays here so
// an already-shared review link still resolves through its redirect.
const ALPHA_PAGES = new Set([
  "/directional-bias.html",
  "/local-extremes.html",
  "/signal-screener.html",
  "/pattern-scanner.html",
  "/alpha-team.html",
]);
// GET only — see isAlphaReadApi. /api/watchlist is readable so the review
// pages can show which pairs are starred; every mutation on it still fails
// for this role, which is what site-auth.test.js pins.
const ALPHA_READ_APIS = [
  "/api/alpha-team/access",
  "/api/health",
  "/api/pattern-scanner",
  "/api/signal-screener",
  "/api/directional-bias",
  "/api/local-extremes",
  "/api/watchlist",
];

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a || ""));
  const bufB = Buffer.from(String(b || ""));
  if (!bufA.length || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function parseCookies(header) {
  return String(header || "")
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean)
    .reduce((cookies, part) => {
      const index = part.indexOf("=");
      if (index === -1) return cookies;
      const name = part.slice(0, index).trim();
      cookies[name] = decodeURIComponent(part.slice(index + 1));
      return cookies;
    }, {});
}

function signingSecret(config) {
  return [
    config.sitePassword,
    config.alphaAccessCode,
    config.adminKey,
    "market-dashboard-site-auth-v1",
  ].filter(Boolean).join(":");
}

function sign(payload, secret) {
  return crypto.createHmac("sha256", secret).update(payload).digest("base64url");
}

function encodeSession(role, config, now = Date.now()) {
  const secret = signingSecret(config);
  if (!secret) return "";
  const expires = now + SESSION_TTL_MS;
  const nonce = crypto.randomBytes(12).toString("base64url");
  const payload = `${role}.${expires}.${nonce}`;
  return `${payload}.${sign(payload, secret)}`;
}

function decodeSession(value, config, now = Date.now()) {
  const secret = signingSecret(config);
  if (!value || !secret) return null;
  const parts = String(value).split(".");
  if (parts.length !== 4) return null;
  const [role, expires, nonce, provided] = parts;
  if (!["owner", "alpha"].includes(role)) return null;
  if (!nonce || Number(expires) <= now) return null;
  const payload = `${role}.${expires}.${nonce}`;
  if (!safeEqual(provided, sign(payload, secret))) return null;
  return { role, expires: Number(expires) };
}

function sessionFromRequest(req, config) {
  return decodeSession(parseCookies(req.headers.cookie)[COOKIE_NAME], config);
}

function cookieOptions(req) {
  const secure = req.secure || req.get("x-forwarded-proto") === "https";
  return [
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
    secure ? "Secure" : null,
  ].filter(Boolean).join("; ");
}

function setSessionCookie(res, req, role, config) {
  res.setHeader("Set-Cookie", `${COOKIE_NAME}=${encodeURIComponent(encodeSession(role, config))}; ${cookieOptions(req)}`);
}

function clearSessionCookie(res) {
  res.setHeader("Set-Cookie", `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

function wantsJson(req) {
  // A Shortcut pushing a briefing without its key gets a 401 it can show, not
  // a redirect to the login page.
  return req.path.startsWith("/api/")
    || isBriefingPagePush(req)
    || String(req.get("accept") || "").includes("application/json");
}

function isAlphaPage(req) {
  return req.method === "GET"
    && req.query
    && req.query.view === "alpha"
    && ALPHA_PAGES.has(req.path);
}

function isAlphaAsset(req) {
  return req.method === "GET" && req.path.startsWith("/assets/");
}

function isAlphaReadApi(req) {
  return req.method === "GET" && ALPHA_READ_APIS.some((prefix) => req.path === prefix || req.path.startsWith(`${prefix}/`));
}

// The broadcast ledger is called by machines — the iOS/GPT shortcut and the
// ShareBot67 agent — which authenticate with an API key and have no session
// cookie to present. Without this bypass the site login would reject every
// one of those requests before the ledger's own key guard ever ran, which is
// exactly the silent failure the ledger exists to prevent. The routes still
// enforce their own key; this only stops site auth from short-circuiting
// them first.
// The reporter news log's intake is called by the same machine callers with
// the same key, so it shares the bypass, as does the FarmClaw handoff queue
// that the FarmClaw agent polls with it, and the phone briefings the same
// Shortcut pushes after generating them.
const LEDGER_API_PREFIXES = ["/api/broadcast-ledger", "/api/reporter-news", "/api/farmclaw", "/api/phone-briefings"];

// The Shortcut may push to the reading page's own address, /briefings/<desk>,
// instead of /api/phone-briefings/<desk>; app.js hands those POSTs to the same
// keyed route. Only POST, and only one path segment: reading the page still
// needs the owner session.
const BRIEFING_PAGE_PUSH_PATH = /^\/briefings\/[^/]+\/?$/;

function isBriefingPagePush(req) {
  return req.method === "POST" && BRIEFING_PAGE_PUSH_PATH.test(req.path);
}

// Potential Buys takes screenshots from the iPhone Share Sheet through one
// keyed route. Only POST, only this exact path: listing, relabelling and
// deleting screenshots (and the images themselves) still need the owner
// session.
const POTENTIAL_BUYS_UPLOAD_PATH = /^\/api\/potential-buys\/upload\/?$/;

function isPotentialBuysUpload(req) {
  return req.method === "POST" && POTENTIAL_BUYS_UPLOAD_PATH.test(req.path);
}

function isLedgerApiPath(req) {
  return isBriefingPagePush(req)
    || isPotentialBuysUpload(req)
    || LEDGER_API_PREFIXES.some((prefix) => req.path === prefix || req.path.startsWith(`${prefix}/`));
}

// The approval path presents only the approver key (it need not hold the
// ledger key), so its one route shares the bypass for that key alone. The
// route still enforces the key itself.
function isReporterApprovalPath(req) {
  return req.method === "POST" && /^\/api\/reporter-news\/[^/]+\/approval\/?$/.test(req.path);
}

// The manual receipt form is opened in a phone browser, which can't set a
// header — so it alone may authenticate with a `key` parameter. Narrowed to
// this one path on purpose: keys in URLs end up in history and access logs.
function isLedgerFormPath(req) {
  return req.path === "/api/broadcast-ledger/manual" || req.path === "/api/broadcast-ledger/status";
}

// GET /api/market-session is clock arithmetic over published session hours:
// which of Sydney/Tokyo/London/New York is open, and whether it is the weekend
// close. It carries no account data, no market data and no credential — the
// overview chip computes the same answer in every visitor's browser already.
//
// Main Hub's Daily Dashboard reads it server-to-server with no browser session
// to present, so site auth would answer `401 Login required` before this route
// ever ran. The alternative was Main Hub holding this site's password to fetch
// something nobody needs a password to know.
//
// Scoped the same way isPublicDecisionRequest below is: read methods only, the
// exact path, nothing beneath it.
function isPublicMarketSessionRequest(req) {
  if (req.method !== "GET" && req.method !== "HEAD") return false;
  return req.path === "/api/market-session" || req.path === "/api/market-session/";
}

// GET /api/youtube/live is the Live Now widget on Main Hub's Media page: which
// of the tracked channels are streaming right now, and what is scheduled next.
//
// Main Hub reads it server-to-server from its own Node process, with no browser
// session to present, so site auth would answer `401 Login required` before the
// YouTube router ever ran — the same caller shape isPublicMarketSessionRequest
// above exists for, and the same reasoning applies: the alternative was Main
// Hub holding this site's password to read which public YouTube streams are
// live, which youtube.com will tell anyone who asks.
//
// What travels is narrowed in services/youtube-live-feed.js before it reaches
// the response: video IDs, titles, channel names, thumbnails, start times and
// viewer counts. No API key, no per-channel failure reasons, no quota state,
// and nothing about this server's own configuration.
//
// Scoped exactly as the two bypasses above are: read methods only, this one
// path, nothing beneath it. /api/youtube/channels and every channel and
// category mutation stay behind the session cookie and ADMIN_API_KEY.
function isPublicYoutubeLiveRequest(req) {
  if (req.method !== "GET" && req.method !== "HEAD") return false;
  return req.path === "/api/youtube/live" || req.path === "/api/youtube/live/";
}

// /api/public-feeds/* serves allow-listed YouTube categories and X templates,
// narrowed to display fields, to other sites' browsers (Archaeo first). Read
// methods and the CORS preflight only; everything else under /api stays
// behind the session. See routes/public-feeds.js.
function isPublicFeedRequest(req) {
  if (req.method !== "GET" && req.method !== "HEAD" && req.method !== "OPTIONS") return false;
  return req.path === "/api/public-feeds" || req.path.startsWith("/api/public-feeds/");
}

// /api/public-playback/* is Archaeo's cross-device resume point. Any method:
// the route itself refuses every request without the X-Playback-Key header
// matching YOUTUBE_PLAYBACK_SYNC_KEY. See routes/youtube-playback.js.
function isPublicPlaybackRequest(req) {
  return req.path.startsWith("/api/public-playback/");
}

// The reporter's public event schedule, narrowed for Main Hub. The overview
// and all neighbouring routes still require their existing session.
function isPublicMacroCalendarRequest(req) {
  if (req.method !== "GET" && req.method !== "HEAD") return false;
  return req.path === "/api/macro/calendar" || req.path === "/api/macro/calendar/";
}

function isPublicAuthPath(req) {
  return req.path === "/login"
    || req.path === "/auth/login"
    || req.path === "/auth/logout"
    || req.path === "/api/auth/session"
    || req.path === "/api/alpha-team/access"
    || req.path === "/api/health";
}

// GET /api/decision is documented in src/routes/decision.js as read-only
// public market data, and the TraderClaw agent polls it with no browser
// session to present. Site auth runs before every API router, so it answered
// `401 Login required` before that route was ever reached. Scoped to the exact
// path and read methods on purpose: /api/decision/journal and every mutating
// journal route stay behind the session cookie and ADMIN_API_KEY.
function isPublicDecisionRequest(req) {
  if (req.method !== "GET" && req.method !== "HEAD") return false;
  return req.path === "/api/decision" || req.path === "/api/decision/";
}

// The TraderClaw learning-journal sync reads Trading Lab evidence with an API
// client, not a browser, so it has no session cookie to present — the same
// shape of caller /api/decision above had to be opened for. Site auth runs
// before every API router, so it answered `401 Login required` before the
// Trading Lab router was ever reached, leaving the sync unable to read the
// source records it exists to journal.
//
// Deliberately narrow, the same way the decision bypass is. Only GET/HEAD, only
// with a valid x-admin-key, and only the four surfaces the sync actually reads.
// /positions and /history are absent on purpose: the strategy-account routes
// already carry open positions, closed-trade history, trade counts and metrics,
// so there is no sync need for the generic ones. /metrics, /experiments,
// /research, and every mutating route stay behind the owner session cookie.
const TRADING_LAB_MACHINE_READ_PATHS = new Set([
  "/api/trading-lab/pipeline",
  "/api/trading-lab/strategy-accounts",
  "/api/trading-lab/signal-actions",
]);

// One path segment only, so this can never widen into a deeper sub-resource.
const STRATEGY_ACCOUNT_DETAIL_PATH = /^\/api\/trading-lab\/strategy-accounts\/[^/]+$/;

// TraderClaw reads Gann observations the same way: an API client with an
// x-admin-key and no session. One exact path, read methods only — the rest
// of /api/gann stays behind the owner session.
const GANN_MACHINE_READ_PATHS = new Set(["/api/gann/observations"]);

function isGannMachineReadRequest(req, adminKey) {
  if (req.method !== "GET" && req.method !== "HEAD") return false;
  const path = req.path.length > 1 && req.path.endsWith("/") ? req.path.slice(0, -1) : req.path;
  return GANN_MACHINE_READ_PATHS.has(path) && isAdminRequest(req, adminKey);
}

function isTradingLabMachineReadRequest(req, adminKey) {
  if (req.method !== "GET" && req.method !== "HEAD") return false;
  const path = req.path.length > 1 && req.path.endsWith("/") ? req.path.slice(0, -1) : req.path;
  if (!TRADING_LAB_MACHINE_READ_PATHS.has(path) && !STRATEGY_ACCOUNT_DETAIL_PATH.test(path)) return false;
  return isAdminRequest(req, adminKey);
}

// Agent Office shows ShareBot67's live newsroom health on its own status
// panel. It reads this server from its Node process, not from browser
// JavaScript — the dashboard key must never reach a browser — so it arrives
// with an x-admin-key and no session cookie, and site auth would otherwise
// answer `401 Login required` before the newsroom router ever ran. That is the
// same shape of caller the Trading Lab exemption above exists for.
//
// As narrow as it is possible to be, because an admin key is a read credential
// for two verification endpoints here and not a second owner session:
//
//   - GET/HEAD only. Nothing that runs a cycle, spends provider credits or
//     posts to Telegram can travel this way.
//   - Two exact paths: health, which Agent Office reads, and preflight, which
//     verifies configuration and the external agent identity without running a
//     cycle or spending provider credits. Cycle reads and every POST stay
//     behind the owner session (and, for writes, the route's admin guard).
//   - Header only. No `?key=` form, because keys in URLs end up in browser
//     history, proxy logs and referrers — /health is read by a server, which
//     can always set a header.
//
// GET /health is safe to expose this way: it carries identifiers, statuses,
// counts and the provider's own error text, and never a credential, a prompt
// body or report content. See docs/newsroom-cycles.md.
const NEWSROOM_MACHINE_READ_PATHS = new Set([
  "/api/newsroom/health",
  "/api/newsroom/preflight",
]);

function isNewsroomHealthMachineReadRequest(req, adminKey) {
  if (req.method !== "GET" && req.method !== "HEAD") return false;
  const path = req.path.length > 1 && req.path.endsWith("/") ? req.path.slice(0, -1) : req.path;
  if (!NEWSROOM_MACHINE_READ_PATHS.has(path)) return false;
  return isAdminRequest(req, adminKey);
}

// Main Hub reuses the existing tracked feeds with the same server credential
// as its newsroom status reader. Header-only, read-only and exact paths:
// channel/account configuration, diagnostics and mutations stay session-gated.
function isTrackedMediaMachineReadRequest(req, adminKey) {
  if (req.method !== "GET" && req.method !== "HEAD") return false;
  const path = req.path.endsWith("/") ? req.path.slice(0, -1) : req.path;
  if (path !== "/api/youtube/channels" && path !== "/api/x/accounts") return false;
  return isAdminRequest(req, adminKey);
}

// Main Hub's Settings page manages the X accounts in its "AI on X" list: it
// tracks an account and puts it into one X template, or takes it back out.
// Its server makes these calls with the same header key as the feed reads
// above; the key never reaches a browser.
//
// Exactly the four calls that needs, and nothing that removes an account from
// tracking, edits a template wholesale, deletes one, or reads diagnostics:
//
//   GET    /api/x/templates                       which templates exist
//   GET    /api/x/accounts/config                 which accounts are tracked
//   POST   /api/x/accounts/config                 track an account
//   POST   /api/x/templates                       create the AI template
//   POST   /api/x/templates/<id>/accounts         add a tracked account to it
//   DELETE /api/x/templates/<id>/accounts/<handle> take one out of it
//
// Header only, and fails closed without a configured admin key, like the
// exemptions above. Each route still runs its own requireAdmin check.
const X_TEMPLATE_MEMBER_PATH = /^\/api\/x\/templates\/[a-z0-9-]{1,40}\/accounts$/;
const X_TEMPLATE_MEMBER_HANDLE_PATH = /^\/api\/x\/templates\/[a-z0-9-]{1,40}\/accounts\/@?[A-Za-z0-9_]{1,15}$/;

function isMainHubXAccountsRequest(req, adminKey) {
  const path = req.path.length > 1 && req.path.endsWith("/") ? req.path.slice(0, -1) : req.path;
  const method = req.method;
  const allowed =
    ((method === "GET" || method === "HEAD") && (path === "/api/x/templates" || path === "/api/x/accounts/config")) ||
    (method === "POST" && (path === "/api/x/accounts/config" || path === "/api/x/templates" || X_TEMPLATE_MEMBER_PATH.test(path))) ||
    (method === "DELETE" && X_TEMPLATE_MEMBER_HANDLE_PATH.test(path));
  return allowed && isAdminRequest(req, adminKey);
}

// Main Hub's News Reporter card ticks a desk off when that desk was written
// today. The desk pages show two kinds of run: what the phone Shortcut pushed
// (already readable with the ledger/admin key under /api/phone-briefings) and
// the Reporter Room's own runs (⚡ Run and newsroom cycles), listed here. Main
// Hub reads this from its server with the same header key as the reads above,
// asking for `fields=meta` so no report text travels. One exact path, GET/HEAD,
// header only; generating, sending and every other Reporter route stay behind
// the owner session.
function isReporterGenerationsMachineReadRequest(req, adminKey) {
  if (req.method !== "GET" && req.method !== "HEAD") return false;
  const path = req.path.length > 1 && req.path.endsWith("/") ? req.path.slice(0, -1) : req.path;
  if (path !== "/api/daily-report/generations") return false;
  return isAdminRequest(req, adminKey);
}

// Main Hub's System Logs shows a Potential Buys card: how many potential trades
// are saved, across how many #tickers. It reads the counts-only summary from
// its server with the same header key as the reads above. One exact path,
// GET/HEAD, header only; the screenshot list, the images, uploads and every
// write stay behind the owner session (uploads behind their own ledger key).
function isPotentialBuysSummaryMachineReadRequest(req, adminKey) {
  if (req.method !== "GET" && req.method !== "HEAD") return false;
  const path = req.path.length > 1 && req.path.endsWith("/") ? req.path.slice(0, -1) : req.path;
  if (path !== "/api/potential-buys/summary") return false;
  return isAdminRequest(req, adminKey);
}

function canAccess(req, session) {
  if (!session) return false;
  if (session.role === "owner") return true;
  return isAlphaPage(req) || isAlphaAsset(req) || isAlphaReadApi(req);
}

function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderLogin(error = "", returnTo = "/") {
  const safeReturnTo = returnTo && String(returnTo).startsWith("/") ? returnTo : "/";
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Market Dashboard Login</title>
  <style>
    :root { color-scheme: dark; font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
    body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #070b12; color: #e8edf5; }
    main { width: min(420px, calc(100vw - 32px)); }
    form { display: grid; gap: 14px; padding: 28px; border: 1px solid rgba(255,255,255,.12); border-radius: 8px; background: #101722; box-shadow: 0 24px 80px rgba(0,0,0,.42); }
    h1 { margin: 0; font-size: 22px; line-height: 1.2; letter-spacing: 0; }
    p { margin: 0; color: #9ca8ba; font-size: 14px; line-height: 1.5; }
    label { display: grid; gap: 8px; font-size: 13px; color: #c9d3e1; }
    input { width: 100%; box-sizing: border-box; padding: 12px 13px; border-radius: 6px; border: 1px solid rgba(255,255,255,.18); background: rgba(255,255,255,.06); color: inherit; font: inherit; }
    input:focus { outline: 2px solid #5aa7ff; outline-offset: 2px; }
    button { min-height: 42px; border: 0; border-radius: 6px; background: #5aa7ff; color: #06111f; font: inherit; font-weight: 700; cursor: pointer; }
    .error { min-height: 20px; color: #ffb4b4; font-size: 13px; }
  </style>
</head>
<body>
  <main>
    <form method="post" action="/auth/login">
      <h1>Market Dashboard</h1>
      <p>Enter the dashboard password or the Alpha Team read-only code.</p>
      <input type="hidden" name="returnTo" value="${escapeHtml(safeReturnTo)}">
      <label>Password
        <input name="password" type="password" autocomplete="current-password" autofocus required>
      </label>
      <button type="submit">Log in</button>
      <div class="error" role="status">${escapeHtml(error)}</div>
    </form>
  </main>
</body>
</html>`;
}

function createSiteAuth(config) {
  const enabled = Boolean(config.sitePassword || config.alphaAccessCode);

  function classifyPassword(password) {
    if (config.sitePassword && safeEqual(password, config.sitePassword)) return "owner";
    if (config.alphaAccessCode && safeEqual(password, config.alphaAccessCode)) return "alpha";
    return null;
  }

  return {
    enabled,
    sessionFromRequest: (req) => sessionFromRequest(req, config),
    setSessionCookie: (res, req, role) => setSessionCookie(res, req, role, config),
    clearSessionCookie,
    classifyPassword,
    requireAccess(req, res, next) {
      if (
        !enabled
        || isPublicAuthPath(req)
        || isPublicDecisionRequest(req)
        || isPublicMarketSessionRequest(req)
        || isPublicYoutubeLiveRequest(req)
        || isPublicFeedRequest(req)
        || isPublicPlaybackRequest(req)
        || isPublicMacroCalendarRequest(req)
      ) {
        next();
        return;
      }
      if (isLedgerApiPath(req)) {
        const keys = { ledgerKey: config.ledgerKey, adminKey: config.adminKey };
        if (isLedgerRequest(req, keys) || (isLedgerFormPath(req) && isLedgerParamRequest(req, keys))) {
          next();
          return;
        }
        if (isReporterApprovalPath(req) && config.approverKeys && isApproverRequest(req, config.approverKeys)) {
          next();
          return;
        }
      }
      if (isTradingLabMachineReadRequest(req, config.adminKey)) {
        next();
        return;
      }
      if (isGannMachineReadRequest(req, config.adminKey)) {
        next();
        return;
      }
      if (isNewsroomHealthMachineReadRequest(req, config.adminKey)) {
        next();
        return;
      }
      if (isTrackedMediaMachineReadRequest(req, config.adminKey)) {
        next();
        return;
      }
      if (isMainHubXAccountsRequest(req, config.adminKey)) {
        next();
        return;
      }
      if (isReporterGenerationsMachineReadRequest(req, config.adminKey)) {
        next();
        return;
      }
      if (isPotentialBuysSummaryMachineReadRequest(req, config.adminKey)) {
        next();
        return;
      }
      const session = sessionFromRequest(req, config);
      if (canAccess(req, session)) {
        req.siteSession = session;
        next();
        return;
      }
      if (wantsJson(req)) {
        res.status(session ? 403 : 401).json({ error: session ? "Read-only access is not allowed for this resource." : "Login required." });
        return;
      }
      const returnTo = encodeURIComponent(req.originalUrl || "/");
      res.redirect(302, `/login?returnTo=${returnTo}`);
    },
    loginPage(req, res) {
      res.setHeader("Cache-Control", "no-store");
      res.send(renderLogin("", req.query.returnTo || "/"));
    },
    login(req, res) {
      const password = req.body && req.body.password;
      const returnTo = req.body && req.body.returnTo && String(req.body.returnTo).startsWith("/")
        ? req.body.returnTo
        : "/";
      const role = classifyPassword(password);
      if (!role) {
        res.status(401);
        res.setHeader("Cache-Control", "no-store");
        res.send(renderLogin("Password was not accepted.", returnTo));
        return;
      }
      setSessionCookie(res, req, role, config);
      res.redirect(303, role === "alpha" && !returnTo.includes("view=alpha") ? "/directional-bias.html?view=alpha" : returnTo);
    },
    logout(req, res) {
      clearSessionCookie(res);
      if (wantsJson(req)) {
        res.status(204).end();
        return;
      }
      res.redirect(303, "/login");
    },
  };
}

module.exports = {
  createSiteAuth,
  isPublicMarketSessionRequest,
  isPublicYoutubeLiveRequest,
  parseCookies,
  decodeSession,
  encodeSession,
  isNewsroomHealthMachineReadRequest,
  isReporterGenerationsMachineReadRequest,
  isMainHubXAccountsRequest,
};
