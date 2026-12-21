/**
 * YouTube Intelligence
 *
 * Hybrid data path, in preference order per channel:
 *
 *   1. YouTube Data API v3 (YOUTUBE_API_KEY) — uploads plus live/upcoming
 *      state, scheduled and actual start times.
 *   2. YouTube RSS (feeds/videos.xml?channel_id=UC...) — uploads only, free,
 *      no key. Requires a *known* channel ID.
 *   3. Last known good feed from cache, served stale, when both fail.
 *
 * Deliberately absent: scraping youtube.com/@handle HTML for a channel ID.
 * That is what used to run here, and it is what broke in production — from a
 * datacenter IP YouTube answers the handle page with a consent/bot-check
 * interstitial instead of the channel document, so the `"channelId":"UC..."`
 * match never fired and every channel failed at step one, before RSS was ever
 * reached.
 *
 * Quota shape (default 10,000 units/day). Per refresh *cycle*, not per page
 * view — everything below is cached server-side:
 *   channels.list       1 unit per channel   (24h TTL; uploads playlist ID is permanent)
 *   playlistItems.list  1 unit per channel   (10min TTL)
 *   videos.list         1 unit per 50 videos, batched across channels, and only
 *                       for new uploads and live/upcoming streams: a finished
 *                       video's status is kept a week (see statusTtl)
 * So at hundreds of channels a refresh costs about one videos.list call plus
 * the playlistItems calls whose cache has expired. search.list is 100 units per call and
 * is never used on the request path — see `liveSearchEnabled` below.
 */

const { createServiceError } = require("../utils/errors");
const { isChannelId } = require("../config/youtube-channels");

const API_BASE = "https://www.googleapis.com/youtube/v3";
const RSS_URL = (channelId) =>
  `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`;

const DEFAULT_TTLS = {
  // Handle -> UC... never changes for a live channel, and a wrong answer here
  // breaks everything downstream, so this is cached hard.
  channelId: 30 * 24 * 60 * 60 * 1000,
  // Uploads playlist ID is permanent; title/avatar change rarely.
  channelMeta: 24 * 60 * 60 * 1000,
  uploads: 10 * 60 * 1000,
  // Live state is the one thing that genuinely moves minute to minute.
  videoStatus: 2 * 60 * 1000,
  // Served only when the live paths are all failing.
  lastGood: 24 * 60 * 60 * 1000,
  feedFailure: 2 * 60 * 1000,
  liveSearch: 30 * 60 * 1000,
};

const REQUEST_TIMEOUT_MS = 10000;
const MAX_VIDEO_IDS_PER_LOOKUP = 50;
// Channel feeds fetched at once on a refresh. Hundreds of tracked channels on
// a cold cache would otherwise open hundreds of sockets to YouTube together.
const FEED_CONCURRENCY = 12;
const QUOTA_KEY = "yt:quota-usage";
const QUOTA_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", dateStyle: "short" });
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
// A finished upload's status never changes; keep it a week.
const FINAL_STATUS_TTL = 7 * DAY;
// Far above 300+ channels x 8 videos, so pruning only drops long-gone videos.
const MAX_KNOWN_STATUSES = 20000;

/**
 * Coarse, safe-to-render failure reasons. The frontend gets one of these plus
 * a short sentence; the provider's own message stays in the server log.
 */
const FAILURE_REASONS = {
  MISSING_API_KEY: "missing-api-key",
  QUOTA_EXCEEDED: "quota-exceeded",
  API_REJECTED: "api-rejected",
  RSS_FAILED: "rss-failed",
  CHANNEL_ID_UNRESOLVED: "channel-id-unresolved",
};

const SAFE_MESSAGES = {
  [FAILURE_REASONS.MISSING_API_KEY]: "YouTube Data API key is not configured",
  [FAILURE_REASONS.QUOTA_EXCEEDED]: "YouTube API quota exhausted",
  [FAILURE_REASONS.API_REJECTED]: "YouTube API rejected the request",
  [FAILURE_REASONS.RSS_FAILED]: "YouTube feed is unavailable",
  [FAILURE_REASONS.CHANNEL_ID_UNRESOLVED]: "Channel ID could not be resolved",
};

/**
 * @param {string} reason  One of FAILURE_REASONS — rendered to the browser.
 * @param {string} detail  Full cause, logged server-side only.
 */
function feedError(reason, detail, statusCode = 502) {
  const error = createServiceError(SAFE_MESSAGES[reason] || "YouTube feed failed", statusCode);
  error.reason = reason;
  error.detail = detail || SAFE_MESSAGES[reason] || "";
  return error;
}

/** Never let an API key reach a log line, an error message or the browser. */
function redactKey(value) {
  return String(value || "").replace(/([?&]key=)[^&\s]+/gi, "$1[redacted]");
}

function decodeXmlEntities(value) {
  if (!value) return value;
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
}

/** Promise.allSettled over `items`, with at most `limit` calls in flight. */
async function settleWithLimit(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  const run = async () => {
    while (next < items.length) {
      const index = next++;
      try {
        results[index] = { status: "fulfilled", value: await worker(items[index], index) };
      } catch (reason) {
        results[index] = { status: "rejected", reason };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(Math.max(1, limit), items.length) }, run));
  return results;
}

function parseFeedXml(xml) {
  const channelTitleMatch = xml.match(/<title>([^<]*)<\/title>/);
  const channelTitle = channelTitleMatch ? decodeXmlEntities(channelTitleMatch[1]) : null;

  const entries = xml.split("<entry>").slice(1);
  const videos = entries
    .map((chunk) => {
      const videoId = (chunk.match(/<yt:videoId>([^<]+)<\/yt:videoId>/) || [])[1];
      const title = (chunk.match(/<title>([^<]*)<\/title>/) || [])[1];
      const published = (chunk.match(/<published>([^<]+)<\/published>/) || [])[1];
      const thumbnail = (chunk.match(/<media:thumbnail url="([^"]+)"/) || [])[1];

      if (!videoId) return null;

      return {
        id: videoId,
        title: decodeXmlEntities(title) || "Untitled",
        publishedAt: published || null,
        url: `https://www.youtube.com/watch?v=${videoId}`,
        thumbnail: thumbnail || `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`,
      };
    })
    .filter(Boolean);

  return { channelTitle, videos };
}

function bestThumbnail(thumbnails, videoId) {
  const picked =
    thumbnails?.maxres || thumbnails?.standard || thumbnails?.high || thumbnails?.medium || thumbnails?.default;
  return picked?.url || (videoId ? `https://img.youtube.com/vi/${videoId}/hqdefault.jpg` : null);
}

function toIso(value) {
  if (!value) return null;
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

/**
 * `liveBroadcastContent` is the API's own live/upcoming/none flag, but it can
 * lag for a few minutes after a stream ends — an `actualEndTime` is the
 * unambiguous "this is a replay now" signal, so it wins.
 */
function classifyVideo(snippet, liveDetails) {
  if (liveDetails?.actualEndTime) return "video";
  const flag = snippet?.liveBroadcastContent;
  if (flag === "live") return "live";
  if (flag === "upcoming") return "upcoming";
  return "video";
}

function sortByPublishedDateDesc(items) {
  return items.slice().sort((a, b) => {
    const aTime = a.publishedAt ? new Date(a.publishedAt).getTime() : 0;
    const bTime = b.publishedAt ? new Date(b.publishedAt).getTime() : 0;
    return bTime - aTime;
  });
}

function chunk(items, size) {
  const out = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

class YouTubeIntelligenceService {
  /**
   * @param {object}  options
   * @param {object}  options.cache     MemoryCache-compatible store.
   * @param {object} [options.idCache]  Optional persistent store for resolved
   *   channel IDs. Persisting them is what lets the RSS fallback survive a
   *   restart on a deploy with no API key.
   * @param {string} [options.apiKey]   YOUTUBE_API_KEY.
   * @param {object} [options.logger]
   */
  constructor({
    cache,
    idCache,
    apiKey = "",
    channels = [],
    ttls = {},
    maxVideosPerChannel = 8,
    requestTimeoutMs = REQUEST_TIMEOUT_MS,
    dailyBudget = 10000,
    liveReserve = 1000,
    quotaCooldownMs = 30 * 60 * 1000,
    liveSearchEnabled = false,
    logger = console,
  } = {}) {
    this.cache = cache;
    this.idCache = idCache || cache;
    this.apiKey = String(apiKey || "").trim();
    this.channels = channels;
    this.ttls = { ...DEFAULT_TTLS, ...ttls };
    this.maxVideosPerChannel = maxVideosPerChannel;
    this.requestTimeoutMs = requestTimeoutMs;
    this.dailyBudget = Math.max(1, Math.floor(dailyBudget));
    this.liveReserve = Math.min(this.dailyBudget, Math.max(0, Math.floor(liveReserve)));
    this.quotaCooldownMs = quotaCooldownMs;
    this.liveSearchEnabled = liveSearchEnabled;
    this.logger = logger;
    // Set when the API answers "out of quota", so an exhausted key is not
    // re-hit on every single refresh for the rest of the day.
    this.quotaCooldownUntil = 0;
    this.pendingStatusLookup = null;
    // Per-video live/upcoming status: id -> { status | null, expiresAt }.
    this.videoStatuses = new Map();
    this.pendingFeeds = new Map();
  }

  get apiConfigured() {
    return Boolean(this.apiKey);
  }

  get quotaCoolingDown() {
    return this.quotaCooldownUntil > Date.now();
  }

  quotaHealth() {
    const day = QUOTA_DAY.format(new Date());
    const data = this.idCache.get(QUOTA_KEY);
    return { day, used: data?.day === day ? data.used : 0, budget: this.dailyBudget, liveReserve: this.liveReserve };
  }

  chargeRequest(resource) {
    const quota = this.quotaHealth();
    const cost = resource === "search" ? 100 : 1;
    const limit = resource === "videos" ? quota.budget : quota.budget - quota.liveReserve;
    if (quota.used + cost > limit) {
      throw feedError(FAILURE_REASONS.QUOTA_EXCEEDED, "Application YouTube API budget reached");
    }
    this.idCache.set(QUOTA_KEY, { day: quota.day, used: quota.used + cost }, 48 * HOUR);
  }

  uploadsTtl(channel, broad) {
    const configuredId = isChannelId(channel.channelId) ? channel.channelId : "";
    const feed = this.cache.get(`yt:lastgood:${channel.handle}:${configuredId}`);
    if (!feed) return this.ttls.uploads;
    const latest = Date.parse(feed.videos?.[0]?.publishedAt);
    const age = Date.now() - latest;
    const activity = age < 24 * HOUR ? 0.25 : age < 7 * 24 * HOUR ? 1 : age < 30 * 24 * HOUR ? 3 : 8;
    const quota = this.quotaHealth();
    const constrained = quota.used >= (quota.budget - quota.liveReserve) * 0.75;
    return Math.max(this.ttls.uploads, HOUR * activity * (broad || constrained ? 2 : 1));
  }

  channelFor(handle) {
    return this.channels.find((channel) => channel.handle === handle) || null;
  }

  log(message) {
    this.logger?.warn?.(`[youtube] ${redactKey(message)}`);
  }

  async fetchWithTimeout(url, options = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.requestTimeoutMs);
    try {
      return await fetch(url, { ...options, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * One YouTube Data API call. Throws a reason-tagged error for every failure
   * mode so callers can decide whether falling back to RSS is worthwhile.
   */
  async apiRequest(resource, params) {
    if (!this.apiConfigured) {
      throw feedError(FAILURE_REASONS.MISSING_API_KEY, "YOUTUBE_API_KEY is not set", 503);
    }

    if (this.quotaCoolingDown) {
      const seconds = Math.ceil((this.quotaCooldownUntil - Date.now()) / 1000);
      throw feedError(
        FAILURE_REASONS.QUOTA_EXCEEDED,
        `skipping ${resource}.list — quota cooldown active for another ${seconds}s`,
      );
    }

    this.chargeRequest(resource);
    const query = new URLSearchParams({ ...params, key: this.apiKey });
    const url = `${API_BASE}/${resource}?${query.toString()}`;

    let response;
    try {
      response = await this.fetchWithTimeout(url, { headers: { Accept: "application/json" } });
    } catch (error) {
      const cause = error.name === "AbortError" ? `timed out after ${this.requestTimeoutMs}ms` : error.message;
      throw feedError(FAILURE_REASONS.API_REJECTED, `${resource}.list request failed: ${cause}`);
    }

    if (!response.ok) {
      const body = await response.text().catch(() => "");
      let apiReason = "";
      let apiMessage = "";
      try {
        const parsed = JSON.parse(body);
        apiReason = parsed?.error?.errors?.[0]?.reason || "";
        apiMessage = parsed?.error?.message || "";
      } catch {
        apiMessage = body.slice(0, 300);
      }

      const quotaReasons = ["quotaExceeded", "dailyLimitExceeded", "rateLimitExceeded", "userRateLimitExceeded"];
      if (quotaReasons.includes(apiReason) || response.status === 429) {
        this.quotaCooldownUntil = Date.now() + this.quotaCooldownMs;
        throw feedError(
          FAILURE_REASONS.QUOTA_EXCEEDED,
          `${resource}.list returned ${response.status} (${apiReason || "rate limited"}): ${apiMessage} — ` +
            `pausing API calls for ${Math.round(this.quotaCooldownMs / 60000)}m`,
        );
      }

      const error = feedError(
        FAILURE_REASONS.API_REJECTED,
        `${resource}.list returned ${response.status}${apiReason ? ` (${apiReason})` : ""}: ${apiMessage}`,
      );
      error.providerStatus = response.status;
      error.providerReason = apiReason;
      throw error;
    }

    try {
      return await response.json();
    } catch (error) {
      throw feedError(FAILURE_REASONS.API_REJECTED, `${resource}.list returned unparseable JSON: ${error.message}`);
    }
  }

  /**
   * Configured ID > cached ID > channels.list lookup. Never scrapes.
   * 1 quota unit, and only on the very first miss for a handle.
   */
  async resolveChannelId(channel) {
    if (isChannelId(channel.channelId)) return channel.channelId;

    const cacheKey = `yt:channelId:${channel.handle}`;
    const cached = this.idCache.get(cacheKey);
    if (cached) return cached;

    if (!this.apiConfigured) {
      throw feedError(
        FAILURE_REASONS.CHANNEL_ID_UNRESOLVED,
        `no channel ID configured for @${channel.handle} and no API key to resolve one — ` +
          `set YOUTUBE_API_KEY, or add the UC... ID via YOUTUBE_CHANNEL_IDS`,
        503,
      );
    }

    return this.idCache.getOrLoad(cacheKey, this.ttls.channelId, async () => {
      // forHandle is the modern lookup; forUsername still resolves the legacy
      // /user/ names some older channels kept.
      for (const params of [{ forHandle: `@${channel.handle}` }, { forUsername: channel.handle }]) {
        const data = await this.apiRequest("channels", { part: "id", ...params });
        const id = data?.items?.[0]?.id;
        if (isChannelId(id)) return id;
      }

      throw feedError(
        FAILURE_REASONS.CHANNEL_ID_UNRESOLVED,
        `channels.list returned no channel for @${channel.handle} — the handle may have been renamed`,
      );
    });
  }

  /** channels.list: uploads playlist + display title. 1 unit, cached 24h. */
  async getChannelMeta(channelId) {
    return this.cache.getOrLoad(`yt:meta:${channelId}`, this.ttls.channelMeta, async () => {
      const data = await this.apiRequest("channels", { part: "snippet,contentDetails,statistics", id: channelId });
      const item = data?.items?.[0];
      if (!item) {
        throw feedError(FAILURE_REASONS.API_REJECTED, `channels.list returned no channel for id ${channelId}`);
      }

      return {
        channelId,
        title: item.snippet?.title || null,
        thumbnail: bestThumbnail(item.snippet?.thumbnails, null),
        uploadsPlaylistId: item.contentDetails?.relatedPlaylists?.uploads || null,
        hasNoPublicUploads: item.statistics?.videoCount === "0",
      };
    });
  }

  /**
   * playlistItems.list against the uploads playlist. 1 unit, cached 10min.
   * The uploads playlist carries scheduled and live streams too, which is why
   * live detection does not need search.list.
   */
  async getUploadsViaApi(channel, channelId, broad) {
    const meta = await this.getChannelMeta(channelId);

    return this.cache.getOrLoad(`yt:uploads:${channelId}`, this.uploadsTtl(channel, broad), async () => {
      const feed = { channelId, title: meta.title || channel.label, videos: [], source: "api" };
      if (!meta.uploadsPlaylistId) {
        if (meta.hasNoPublicUploads) return feed;
        throw feedError(FAILURE_REASONS.API_REJECTED, `channel ${channelId} exposes no uploads playlist`);
      }

      let data;
      try {
        data = await this.apiRequest("playlistItems", {
          part: "snippet,contentDetails",
          playlistId: meta.uploadsPlaylistId,
          maxResults: String(this.maxVideosPerChannel),
        });
      } catch (error) {
        // YouTube can list an uploads playlist ID before the channel has any
        // public uploads, then answer playlistNotFound when asked for its items.
        if (meta.hasNoPublicUploads && error.providerStatus === 404 && error.providerReason === "playlistNotFound") {
          return feed;
        }
        throw error;
      }

      feed.videos = (data?.items || [])
        .map((item) => {
          const videoId = item.contentDetails?.videoId || item.snippet?.resourceId?.videoId;
          if (!videoId) return null;
          return {
            id: videoId,
            title: item.snippet?.title || "Untitled",
            // videoPublishedAt is the video's own date; snippet.publishedAt is
            // when it was added to the playlist, which drifts on re-uploads.
            publishedAt: toIso(item.contentDetails?.videoPublishedAt),
            url: `https://www.youtube.com/watch?v=${videoId}`,
            thumbnail: bestThumbnail(item.snippet?.thumbnails, videoId),
          };
        })
        .filter(Boolean);

      return feed;
    });
  }

  /** Free, keyless, uploads-only. Needs a known channel ID. */
  async getUploadsViaRss(channel, channelId, broad) {
    return this.cache.getOrLoad(`yt:rss:${channelId}`, this.uploadsTtl(channel, broad), async () => {
      let response;
      try {
        response = await this.fetchWithTimeout(RSS_URL(channelId), { headers: { Accept: "application/xml" } });
      } catch (error) {
        const cause = error.name === "AbortError" ? `timed out after ${this.requestTimeoutMs}ms` : error.message;
        throw feedError(FAILURE_REASONS.RSS_FAILED, `RSS request failed for ${channelId}: ${cause}`);
      }

      if (!response.ok) {
        throw feedError(FAILURE_REASONS.RSS_FAILED, `RSS returned ${response.status} for ${channelId}`);
      }

      const xml = await response.text();
      const { channelTitle, videos } = parseFeedXml(xml);

      return {
        channelId,
        title: channelTitle || channel.label,
        videos: videos.slice(0, this.maxVideosPerChannel),
        source: "rss",
      };
    });
  }

  /**
   * How long one video's looked-up status stays good. Only live and upcoming
   * streams can change state, so they are re-checked on the short live TTL;
   * a finished upload or replay never becomes live again and is kept for a
   * week. An upcoming stream far from its start is checked less often, and
   * a video the API did not return (private, deleted) is not asked about
   * again for a day.
   */
  statusTtl(status) {
    if (!status) return DAY;
    if (status.state === "live") return this.ttls.videoStatus;
    if (status.state === "upcoming") {
      const start = Date.parse(status.scheduledStartTime);
      const untilStart = Number.isFinite(start) ? start - Date.now() : 0;
      return untilStart > 6 * HOUR ? Math.max(this.ttls.videoStatus, 30 * 60 * 1000) : this.ttls.videoStatus;
    }
    return FINAL_STATUS_TTL;
  }

  /**
   * videos.list for live/upcoming state and start times, 1 unit per 50 IDs.
   *
   * Statuses are cached per video with statusTtl(), so a refresh asks only
   * about new uploads and the few live or upcoming streams. Re-checking every
   * tracked video every two minutes (the old single-entry cache, which every
   * category, the "all" view and the public feeds also evicted from each
   * other) costs ~50 units a refresh at 300+ channels and spent the whole
   * live reserve within the hour, which is what left live detection
   * "degraded".
   *
   * Returns the statuses it knows (fresh or, when a lookup fails, the last
   * ones seen) rather than throwing: losing live state should degrade the
   * page, not fail it.
   */
  async getVideoStatuses(videoIds) {
    const ids = Array.from(new Set(videoIds.filter(Boolean))).sort();
    if (!ids.length || !this.apiConfigured) return {};

    const now = Date.now();
    const known = this.videoStatuses;
    const stale = ids.filter((id) => {
      const entry = known.get(id);
      return !entry || entry.expiresAt <= now;
    });

    if (stale.length) {
      try {
        await this.lookupStatuses(stale);
      } catch (error) {
        this.log(`live/upcoming status lookup failed: ${error.detail || error.message}`);
        if (!ids.some((id) => known.get(id)?.status)) return {};
      }
    }

    const statuses = {};
    ids.forEach((id) => {
      const status = known.get(id)?.status;
      if (status) statuses[id] = status;
    });
    return statuses;
  }

  /** Looks up `ids` (batched), sharing an in-flight lookup for the same IDs. */
  async lookupStatuses(ids) {
    const pending = this.pendingStatusLookup;
    const missing = pending ? ids.filter((id) => !pending.ids.has(id)) : ids;
    const waits = pending ? [pending.promise] : [];
    if (missing.length) {
      const promise = (async () => {
        for (const batch of chunk(missing, MAX_VIDEO_IDS_PER_LOOKUP)) {
          const data = await this.apiRequest("videos", {
            part: "snippet,liveStreamingDetails",
            id: batch.join(","),
          });
          const returned = new Set();
          (data?.items || []).forEach((item) => {
            const live = item.liveStreamingDetails;
            const status = {
              state: classifyVideo(item.snippet, live),
              title: item.snippet?.title || null,
              thumbnail: bestThumbnail(item.snippet?.thumbnails, item.id),
              publishedAt: toIso(item.snippet?.publishedAt),
              scheduledStartTime: toIso(live?.scheduledStartTime),
              actualStartTime: toIso(live?.actualStartTime),
              actualEndTime: toIso(live?.actualEndTime),
              concurrentViewers: live?.concurrentViewers ? Number(live.concurrentViewers) : null,
            };
            returned.add(item.id);
            this.rememberStatus(item.id, status);
          });
          // videos.list silently omits private or deleted videos.
          batch.filter((id) => !returned.has(id)).forEach((id) => this.rememberStatus(id, null));
        }
      })();
      const entry = { ids: new Set(missing), promise };
      this.pendingStatusLookup = entry;
      promise.finally(() => {
        if (this.pendingStatusLookup === entry) this.pendingStatusLookup = null;
      }).catch(() => {});
      waits.push(promise);
    }
    const results = await Promise.allSettled(waits);
    const failed = results.find((result) => result.status === "rejected");
    if (failed) throw failed.reason;
  }

  rememberStatus(id, status) {
    const known = this.videoStatuses;
    // Re-inserting keeps the Map in least-recently-checked order for pruning.
    known.delete(id);
    known.set(id, { status, expiresAt: Date.now() + this.statusTtl(status) });
    while (known.size > MAX_KNOWN_STATUSES) known.delete(known.keys().next().value);
  }

  /**
   * Opt-in only (YOUTUBE_LIVE_SEARCH_ENABLED=true). search.list costs 100
   * units per call against a 10,000/day default quota, so four channels polled
   * every 30 minutes is ~19,000 units/day — twice the free allowance on its
   * own. The uploads-playlist path above already surfaces live and scheduled
   * streams for channels that publish them normally; enable this only with a
   * raised quota, and expect the TTL to do the heavy lifting.
   */
  async findLiveViaSearch(channelId) {
    if (!this.liveSearchEnabled || !this.apiConfigured) return [];

    try {
      return await this.cache.getOrLoad(`yt:livesearch:${channelId}`, this.ttls.liveSearch, async () => {
        const data = await this.apiRequest("search", {
          part: "snippet",
          channelId,
          eventType: "live",
          type: "video",
          maxResults: "3",
        });
        return (data?.items || []).map((item) => item.id?.videoId).filter(Boolean);
      });
    } catch (error) {
      this.log(`live search failed for ${channelId}: ${error.detail || error.message}`);
      return [];
    }
  }

  /**
   * Uploads for one channel, walking API -> RSS -> last-known-good.
   * Accepts a handle or a channel object so the existing per-channel route
   * keeps working unchanged.
   */
  async getChannelFeed(channelOrHandle, { broad = false } = {}) {
    const channel =
      typeof channelOrHandle === "string" ? this.channelFor(channelOrHandle) : channelOrHandle;

    if (!channel) {
      throw createServiceError(`Unknown YouTube channel: ${channelOrHandle}`, 404);
    }

    const configuredId = isChannelId(channel.channelId) ? channel.channelId : "";
    const cacheScope = `${channel.handle}:${configuredId}`;
    const lastGoodKey = `yt:lastgood:${cacheScope}`;
    const failureKey = `yt:feed-failure:${cacheScope}`;

    // Share the full attempt across simultaneous page and widget requests.
    // Successful refreshes already use the uploads caches. Store only failures
    // here so a bad source cannot start a new provider call on every page load.
    const result = await this.cache.getOrLoad(failureKey, 0, async () => {
      try {
        const feed = await this.loadChannelFeed(channel, broad);
        this.cache.set(lastGoodKey, feed, this.ttls.lastGood);
        return { feed };
      } catch (error) {
        return this.cache.set(failureKey, { error }, this.ttls.feedFailure);
      }
    });

    if (result.feed) return { ...result.feed, handle: channel.handle, stale: false };

    const lastGood = this.cache.get(lastGoodKey);
    if (lastGood) {
      return { ...lastGood, handle: channel.handle, source: "cache", stale: true };
    }
    throw result.error;
  }

  async loadChannelFeed(channel, broad) {
    let channelId = null;
    let firstError = null;

    try {
      channelId = await this.resolveChannelId(channel);
    } catch (error) {
      this.log(`@${channel.handle}: ${error.detail || error.message}`);
      firstError = error;
    }

    if (channelId && broad) {
      try {
        const feed = await this.getUploadsViaRss(channel, channelId, broad);
        if (feed.videos.length) return feed;
      } catch (error) {
        firstError ||= error;
      }
    }

    if (channelId && this.apiConfigured) {
      try {
        return await this.getUploadsViaApi(channel, channelId, broad);
      } catch (error) {
        this.log(`@${channel.handle}: API uploads failed, trying RSS — ${error.detail || error.message}`);
        firstError = firstError || error;
      }
    }

    if (channelId) {
      try {
        return await this.getUploadsViaRss(channel, channelId, broad);
      } catch (error) {
        this.log(`@${channel.handle}: RSS failed — ${error.detail || error.message}`);
        firstError = firstError || error;
      }
    }

    throw firstError || feedError(FAILURE_REASONS.RSS_FAILED, `no feed available for @${channel.handle}`);
  }

  /**
   * The whole page in one call: uploads for every channel, then a single
   * batched live/upcoming lookup across all of them.
   */
  async getIntelligence(channels = this.channels, { broad = false } = {}) {
    const key = JSON.stringify([broad, channels]);
    if (!this.pendingFeeds.has(key)) {
      this.pendingFeeds.set(key, this.buildIntelligence(channels, broad).finally(() => this.pendingFeeds.delete(key)));
    }
    return this.pendingFeeds.get(key);
  }

  async buildIntelligence(channels, broad) {
    const results = await settleWithLimit(channels, FEED_CONCURRENCY, (channel) => this.getChannelFeed(channel, { broad }));

    const feeds = channels.map((channel, index) => {
      const result = results[index];
      if (result.status === "fulfilled") {
        return { channel, feed: result.value, error: null };
      }
      return { channel, feed: null, error: result.reason };
    });

    const videoIds = feeds.flatMap((entry) => (entry.feed?.videos || []).map((video) => video.id));

    if (this.liveSearchEnabled) {
      const extra = await settleWithLimit(
        feeds.filter((entry) => entry.feed?.channelId), FEED_CONCURRENCY,
        (entry) => this.findLiveViaSearch(entry.feed.channelId),
      );
      extra.flatMap((result) => (result.status === "fulfilled" ? result.value : [])).forEach((id) => videoIds.push(id));
    }

    const statuses = await this.getVideoStatuses(videoIds);
    const statusesAvailable = Object.keys(statuses).length > 0;

    const channelPayload = [];
    const failedFeeds = [];
    const allVideos = [];

    feeds.forEach(({ channel, feed, error }) => {
      if (!feed) {
        const reason = error?.reason || FAILURE_REASONS.RSS_FAILED;
        failedFeeds.push({
          handle: channel.handle,
          label: channel.label,
          category: channel.category,
          categoryId: channel.categoryId,
          reason,
          // Safe by construction: SAFE_MESSAGES text only, never the detail.
          error: SAFE_MESSAGES[reason] || "Failed to load feed",
        });
        channelPayload.push({
          handle: channel.handle,
          label: channel.label,
          category: channel.category,
          categoryId: channel.categoryId,
          reason,
          error: SAFE_MESSAGES[reason] || "Failed to load feed",
        });
        return;
      }

      const videos = feed.videos.map((video) => {
        const status = statuses[video.id];
        return {
          ...video,
          // API metadata wins where present — an upcoming stream's placeholder
          // title and thumbnail are refreshed the moment it goes live.
          title: status?.title || video.title,
          thumbnail: status?.thumbnail || video.thumbnail,
          publishedAt: status?.publishedAt || video.publishedAt,
          state: status?.state || "video",
          scheduledStartTime: status?.scheduledStartTime || null,
          actualStartTime: status?.actualStartTime || null,
          concurrentViewers: status?.concurrentViewers ?? null,
          statusSource: status ? "api" : feed.source,
          channelHandle: channel.handle,
          channelLabel: channel.label,
          channelCategory: channel.category,
          channelCategoryId: channel.categoryId,
        };
      });

      channelPayload.push({
        handle: channel.handle,
        label: channel.label,
        category: channel.category,
        categoryId: channel.categoryId,
        channelId: feed.channelId,
        title: feed.title,
        source: feed.source,
        stale: Boolean(feed.stale),
        videos,
      });

      allVideos.push(...videos);
    });

    const sorted = sortByPublishedDateDesc(allVideos);
    const live = sorted.filter((video) => video.state === "live");
    const upcoming = sorted
      .filter((video) => video.state === "upcoming")
      .sort((a, b) => {
        const aTime = a.scheduledStartTime ? new Date(a.scheduledStartTime).getTime() : Infinity;
        const bTime = b.scheduledStartTime ? new Date(b.scheduledStartTime).getTime() : Infinity;
        return aTime - bTime;
      });

    return {
      // `videos` stays the full chronological feed the existing frontend
      // already renders; `live` / `upcoming` are subsets of it.
      videos: sorted,
      live,
      upcoming,
      channels: channelPayload,
      failedFeeds,
      meta: {
        apiConfigured: this.apiConfigured,
        // "unavailable" is what the page uses to explain an empty live section
        // without pretending it checked.
        liveDetection: statusesAvailable ? "api" : this.apiConfigured ? "degraded" : "unavailable",
        // The client needs this to tell "8 uploads" from "at least 8 uploads".
        maxVideosPerChannel: this.maxVideosPerChannel,
        feedHealth: {
          requested: channels.length,
          available: channelPayload.filter((channel) => !channel.error && !channel.stale).length,
          cached: channelPayload.filter((channel) => channel.stale).length,
          failed: failedFeeds.length,
          quota: this.quotaHealth(),
        },
        quotaCoolingDown: this.quotaCoolingDown,
        generatedAt: new Date().toISOString(),
      },
    };
  }
}

// Retained so existing imports keep resolving after the rename.
const YouTubeFeedService = YouTubeIntelligenceService;

module.exports = {
  YouTubeIntelligenceService,
  YouTubeFeedService,
  FAILURE_REASONS,
  SAFE_MESSAGES,
  parseFeedXml,
  classifyVideo,
  redactKey,
  settleWithLimit,
  FEED_CONCURRENCY,
};
