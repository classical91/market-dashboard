const { createServiceError, describeNetworkError } = require("../utils/errors");

/**
 * Who among the accounts a user follows has gone quiet.
 *
 * One paginated call to the following endpoint (up to 1,000 accounts a page)
 * carries each account's `most_recent_tweet_id`. A post ID is a snowflake
 * whose upper bits are its creation time, so the last-post date comes out of
 * the ID itself: no per-account timeline calls, and the whole scan costs
 * about one request per thousand follows.
 *
 * The scan spends X API credits, so results are cached per handle and only a
 * deliberate refresh goes back upstream. The inactivity cut-off is applied by
 * the caller (the UI filters locally), so changing it never costs a request.
 */
const X_USER_LOOKUP_URL = (handle) =>
  `https://api.x.com/2/users/by/username/${encodeURIComponent(handle)}`;
const X_FOLLOWING_URL = (userId) => `https://api.x.com/2/users/${encodeURIComponent(userId)}/following`;

const TWITTER_EPOCH_MS = 1288834974657n;
const REQUEST_TIMEOUT_MS = 15000;
const PAGE_SIZE = 1000;
// X caps how many accounts one user may follow far above this, but a scan
// that size would burn real money for a page nobody will read to the end.
const MAX_PAGES = 10;
const RESULT_TTL_MS = 6 * 60 * 60 * 1000;
const HANDLE_PATTERN = /^[A-Za-z0-9_]{1,15}$/;

function xBearerToken() {
  const raw = (
    process.env.X_API_BEARER_TOKEN ||
    process.env.X_BEARER_TOKEN ||
    process.env.TWITTER_BEARER_TOKEN ||
    ""
  ).trim();
  return raw.replace(/^["']|["']$/g, "").replace(/^Bearer\s+/i, "").trim();
}

function normalizeHandle(value) {
  const handle = String(value || "")
    .trim()
    .replace(/^@+/, "");
  return HANDLE_PATTERN.test(handle) ? handle : null;
}

/** Creation time encoded in an X post (snowflake) ID, or null if it is not one. */
function snowflakeTime(id) {
  if (!/^\d{1,20}$/.test(String(id || ""))) return null;
  const ms = Number((BigInt(id) >> 22n) + TWITTER_EPOCH_MS);
  // IDs from before snowflakes (2010) decode to nonsense; refuse them.
  return ms > Number(TWITTER_EPOCH_MS) && ms < Date.now() + 24 * 60 * 60 * 1000 ? ms : null;
}

function statusMessage(status, detail) {
  const suffix = detail ? `: ${detail}` : "";
  if (status === 401) {
    return `X rejected the bearer token (401). Check X_API_BEARER_TOKEN${suffix}`;
  }
  if (status === 403) {
    return `X denied the following lookup (403). Your X API plan may not include the following endpoint, or the account is protected${suffix}`;
  }
  if (status === 404) return `X account not found${suffix}`;
  if (status === 429) return `X rate limit or usage cap reached (429). Try again later${suffix}`;
  return `X API error ${status}${suffix}`;
}

async function readDetail(response) {
  try {
    const body = await response.json();
    const detail =
      body?.detail || body?.title || body?.errors?.[0]?.detail || body?.errors?.[0]?.message || "";
    return String(detail).slice(0, 200);
  } catch {
    return "";
  }
}

function describeFollow(user) {
  const lastPostMs = user.most_recent_tweet_id ? snowflakeTime(user.most_recent_tweet_id) : null;
  return {
    id: user.id,
    handle: user.username,
    name: user.name || user.username,
    protected: Boolean(user.protected),
    followers: user.public_metrics?.followers_count ?? null,
    postCount: user.public_metrics?.tweet_count ?? null,
    lastPostId: user.most_recent_tweet_id || null,
    lastPostAt: lastPostMs ? new Date(lastPostMs).toISOString() : null,
  };
}

class XFollowingService {
  constructor({ fetchImpl, now = () => Date.now(), ttlMs = RESULT_TTL_MS, maxPages = MAX_PAGES } = {}) {
    // Resolved per call so tests that swap global.fetch are honoured.
    this.fetchImpl = fetchImpl || null;
    this.now = now;
    this.ttlMs = ttlMs;
    this.maxPages = maxPages;
    this.results = new Map();
    this.inflight = new Map();
  }

  isConfigured() {
    return Boolean(xBearerToken());
  }

  async getJson(url) {
    const token = xBearerToken();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    let response;
    try {
      response = await (this.fetchImpl || fetch)(url, {
        headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
        signal: controller.signal,
      });
    } catch (err) {
      const reason = err?.name === "AbortError" ? "timed out" : describeNetworkError(err);
      throw createServiceError(`Could not reach the X API (${reason})`, 502);
    } finally {
      clearTimeout(timer);
    }

    if (!response.ok) {
      const detail = await readDetail(response);
      // Pass the user-facing statuses through; anything else is X's fault.
      const status = [401, 403, 404, 429].includes(response.status) ? response.status : 502;
      const error = createServiceError(statusMessage(response.status, detail), status === 401 ? 502 : status);
      error.upstreamStatus = response.status;
      throw error;
    }
    return response.json();
  }

  async scan(handle) {
    const lookup = await this.getJson(`${X_USER_LOOKUP_URL(handle)}?user.fields=public_metrics`);
    const user = lookup?.data;
    if (!user?.id) {
      throw createServiceError(`X account @${handle} not found`, 404);
    }

    const follows = [];
    let nextToken = null;
    let pages = 0;
    do {
      const params = new URLSearchParams({
        max_results: String(PAGE_SIZE),
        "user.fields": "most_recent_tweet_id,public_metrics,protected,name,username",
      });
      if (nextToken) params.set("pagination_token", nextToken);
      const page = await this.getJson(`${X_FOLLOWING_URL(user.id)}?${params.toString()}`);
      for (const entry of page?.data || []) follows.push(describeFollow(entry));
      nextToken = page?.meta?.next_token || null;
      pages += 1;
    } while (nextToken && pages < this.maxPages);

    return {
      handle: user.username || handle,
      userId: user.id,
      followingCount: user.public_metrics?.following_count ?? follows.length,
      scannedCount: follows.length,
      truncated: Boolean(nextToken),
      pages,
      fetchedAt: new Date(this.now()).toISOString(),
      follows,
    };
  }

  /**
   * Returns the follow list with each account's last-post time. Served from
   * cache unless `refresh` is set or the cached scan has expired.
   */
  async getFollowing(rawHandle, { refresh = false } = {}) {
    const handle = normalizeHandle(rawHandle);
    if (!handle) throw createServiceError("Enter a valid X handle (letters, numbers, underscore)", 400);
    if (!this.isConfigured()) {
      throw createServiceError("X API is not configured. Set X_API_BEARER_TOKEN to scan follows.", 503);
    }

    const key = handle.toLowerCase();
    const cached = this.results.get(key);
    if (!refresh && cached && this.now() - cached.storedAt < this.ttlMs) {
      return { ...cached.result, cached: true };
    }

    // Two clicks in a row share one scan instead of paying for two.
    if (this.inflight.has(key)) return this.inflight.get(key);
    const pending = this.scan(handle)
      .then((result) => {
        this.results.set(key, { storedAt: this.now(), result });
        return { ...result, cached: false };
      })
      .finally(() => this.inflight.delete(key));
    this.inflight.set(key, pending);
    return pending;
  }
}

module.exports = { XFollowingService, snowflakeTime, normalizeHandle };
