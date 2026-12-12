"use strict";

// Covers the hybrid YouTube path end to end with a stubbed global fetch:
// API configured, API key missing, quota exhaustion, RSS failure, one channel
// down while others work, and the live / upcoming / normal-upload states.

const test = require("node:test");
const assert = require("node:assert");

const { YouTubeIntelligenceService, FAILURE_REASONS, redactKey } = require("../src/services/youtube");
const { MemoryCache } = require("../src/services/cache");
const {
  YOUTUBE_CHANNELS,
  resolveYoutubeChannels,
  parseChannelIdOverrides,
} = require("../src/config/youtube-channels");

const CHANNELS = [
  { handle: "stockmoe", label: "StockMoe", category: "Crypto", channelId: "UCaaaaaaaaaaaaaaaaaaaaaa" },
  { handle: "cryptosrus", label: "CryptosRUs", category: "Crypto", channelId: "UCbbbbbbbbbbbbbbbbbbbbbb" },
];

const SILENT_LOGGER = { warn() {} };

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}

function xmlResponse(xml, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => {
      throw new Error("not json");
    },
    text: async () => xml,
  };
}

function rssFeed(title, videoId) {
  return `<?xml version="1.0"?><feed><title>${title}</title><entry>` +
    `<yt:videoId>${videoId}</yt:videoId><title>${title} upload</title>` +
    `<published>2026-08-01T10:00:00+00:00</published>` +
    `<media:thumbnail url="https://i.ytimg.com/vi/${videoId}/hq.jpg"/>` +
    `</entry></feed>`;
}

function playlistItems(videoId, title) {
  return {
    items: [
      {
        contentDetails: { videoId, videoPublishedAt: "2026-08-01T10:00:00Z" },
        snippet: { title, thumbnails: { high: { url: `https://i.ytimg.com/vi/${videoId}/hq.jpg` } } },
      },
    ],
  };
}

function channelMeta(channelId, title) {
  return {
    items: [
      {
        id: channelId,
        snippet: { title, thumbnails: {} },
        contentDetails: { relatedPlaylists: { uploads: channelId.replace(/^UC/, "UU") } },
      },
    ],
  };
}

/**
 * Routes stubbed responses by URL fragment and records every request so tests
 * can assert on quota behaviour (e.g. that search.list is never called).
 */
function stubFetch(routes) {
  const calls = [];
  global.fetch = async (url) => {
    calls.push(String(url));
    for (const [fragment, responder] of Object.entries(routes)) {
      if (String(url).includes(fragment)) {
        const value = typeof responder === "function" ? responder(String(url), calls) : responder;
        if (value instanceof Error) throw value;
        return value;
      }
    }
    throw new Error(`unstubbed fetch: ${url}`);
  };
  return calls;
}

function makeService(overrides = {}) {
  return new YouTubeIntelligenceService({
    cache: new MemoryCache(),
    apiKey: "test-key",
    channels: CHANNELS,
    logger: SILENT_LOGGER,
    ...overrides,
  });
}

const originalFetch = global.fetch;
test.afterEach(() => {
  global.fetch = originalFetch;
});

/* ── A. API key configured and working ─────────────────────────────────── */

test("A: with a working API key, uploads and live state come from the Data API", async () => {
  stubFetch({
    "/channels?": (url) =>
      jsonResponse(channelMeta(url.includes("UCaaa") ? "UCaaaaaaaaaaaaaaaaaaaaaa" : "UCbbbbbbbbbbbbbbbbbbbbbb", "Chan")),
    "/playlistItems?": (url) =>
      jsonResponse(playlistItems(url.includes("UUaaa") ? "vid-a" : "vid-b", "An upload")),
    "/videos?": jsonResponse({
      items: [
        {
          id: "vid-a",
          snippet: { title: "An upload", liveBroadcastContent: "none", publishedAt: "2026-08-01T10:00:00Z", thumbnails: {} },
        },
        {
          id: "vid-b",
          snippet: { title: "An upload", liveBroadcastContent: "none", publishedAt: "2026-08-01T09:00:00Z", thumbnails: {} },
        },
      ],
    }),
  });

  const payload = await makeService().getIntelligence();

  assert.equal(payload.failedFeeds.length, 0);
  assert.equal(payload.videos.length, 2);
  assert.equal(payload.meta.apiConfigured, true);
  assert.equal(payload.meta.liveDetection, "api");
  assert.equal(payload.channels[0].source, "api");
  assert.equal(payload.videos[0].channelLabel, "StockMoe");
});

test("A: no search.list call is made on the request path", async () => {
  const calls = stubFetch({
    "/channels?": jsonResponse(channelMeta("UCaaaaaaaaaaaaaaaaaaaaaa", "Chan")),
    "/playlistItems?": jsonResponse(playlistItems("vid-a", "An upload")),
    "/videos?": jsonResponse({ items: [] }),
  });

  await makeService().getIntelligence();

  assert.ok(
    calls.every((url) => !url.includes("/youtube/v3/search")),
    "search.list costs 100 units and must not run per request",
  );
});

test("A: repeated refreshes are served from cache rather than re-hitting the API", async () => {
  const calls = stubFetch({
    "/channels?": jsonResponse(channelMeta("UCaaaaaaaaaaaaaaaaaaaaaa", "Chan")),
    "/playlistItems?": jsonResponse(playlistItems("vid-a", "An upload")),
    "/videos?": jsonResponse({ items: [] }),
  });

  const service = makeService();
  await service.getIntelligence();
  const afterFirst = calls.length;
  await service.getIntelligence();
  await service.getIntelligence();

  assert.equal(calls.length, afterFirst, "cached refreshes must not spend quota");
});

/* ── B. API key missing ────────────────────────────────────────────────── */

test("B: with no API key, known channel IDs still serve uploads over RSS", async () => {
  stubFetch({
    "feeds/videos.xml": (url) => xmlResponse(rssFeed("Chan", url.includes("UCaaa") ? "vid-a" : "vid-b")),
  });

  const payload = await makeService({ apiKey: "" }).getIntelligence();

  assert.equal(payload.failedFeeds.length, 0);
  assert.equal(payload.videos.length, 2);
  assert.equal(payload.meta.apiConfigured, false);
  assert.equal(payload.meta.liveDetection, "unavailable");
  assert.equal(payload.channels[0].source, "rss");
  assert.deepEqual(payload.live, []);
  assert.deepEqual(payload.upcoming, []);
});

test("B: with no API key and no known channel ID, the failure names the cause", async () => {
  stubFetch({});

  const service = makeService({
    apiKey: "",
    channels: [{ handle: "stockmoe", label: "StockMoe", category: "Stocks", channelId: "" }],
  });
  const payload = await service.getIntelligence();

  assert.equal(payload.failedFeeds.length, 1);
  assert.equal(payload.failedFeeds[0].reason, FAILURE_REASONS.CHANNEL_ID_UNRESOLVED);
});

test("B: the handle page is never scraped, whatever the configuration", async () => {
  const calls = stubFetch({
    "feeds/videos.xml": xmlResponse(rssFeed("Chan", "vid-a")),
  });

  await makeService({ apiKey: "" }).getIntelligence();

  assert.ok(
    calls.every((url) => !/youtube\.com\/@/.test(url)),
    "channel IDs must never be scraped from the handle page again",
  );
});

/* ── C. API quota / API failure ────────────────────────────────────────── */

test("C: a quota error falls back to RSS and starts a cooldown", async () => {
  const calls = stubFetch({
    "/channels?": jsonResponse(
      { error: { message: "quota", errors: [{ reason: "quotaExceeded" }] } },
      403,
    ),
    "feeds/videos.xml": (url) => xmlResponse(rssFeed("Chan", url.includes("UCaaa") ? "vid-a" : "vid-b")),
  });

  const service = makeService();
  const payload = await service.getIntelligence();

  assert.equal(payload.failedFeeds.length, 0, "RSS should carry the page when quota is gone");
  assert.equal(payload.videos.length, 2);
  assert.equal(payload.channels[0].source, "rss");
  assert.equal(service.quotaCoolingDown, true);
  assert.equal(payload.meta.quotaCoolingDown, true);

  // While cooling down, no further API calls are attempted at all.
  const beforeSecondRun = calls.filter((url) => url.includes("googleapis.com")).length;
  await service.getIntelligence();
  const afterSecondRun = calls.filter((url) => url.includes("googleapis.com")).length;
  assert.equal(afterSecondRun, beforeSecondRun, "an exhausted key must not be re-hit every refresh");
});

test("C: a rejected key falls back to RSS without claiming quota trouble", async () => {
  stubFetch({
    "/channels?": jsonResponse({ error: { message: "bad key", errors: [{ reason: "keyInvalid" }] } }, 400),
    "feeds/videos.xml": xmlResponse(rssFeed("Chan", "vid-a")),
  });

  const service = makeService();
  const payload = await service.getIntelligence();

  assert.equal(payload.videos.length, 2);
  assert.equal(service.quotaCoolingDown, false);
});

/* ── D. RSS temporarily unavailable ────────────────────────────────────── */

test("D: a transient RSS outage is served from the last known good feed", async () => {
  let rssUp = true;
  stubFetch({
    "feeds/videos.xml": (url) =>
      rssUp ? xmlResponse(rssFeed("Chan", url.includes("UCaaa") ? "vid-a" : "vid-b")) : xmlResponse("", 503),
  });

  const service = makeService({ apiKey: "", ttls: { uploads: 0 } });
  const warm = await service.getIntelligence();
  assert.equal(warm.videos.length, 2);

  rssUp = false;
  const degraded = await service.getIntelligence();

  assert.equal(degraded.failedFeeds.length, 0);
  assert.equal(degraded.videos.length, 2);
  assert.equal(degraded.channels[0].stale, true);
  assert.equal(degraded.channels[0].source, "cache");
});

test("D: an RSS outage with no cached feed reports rss-failed", async () => {
  stubFetch({ "feeds/videos.xml": xmlResponse("", 500) });

  const payload = await makeService({ apiKey: "" }).getIntelligence();

  assert.equal(payload.failedFeeds.length, 2);
  assert.equal(payload.failedFeeds[0].reason, FAILURE_REASONS.RSS_FAILED);
  assert.deepEqual(payload.videos, []);
});

test("a channel with zero public uploads can have an uploads playlist that returns 404", async (t) => {
  const channel = CHANNELS[0];
  const meta = channelMeta(channel.channelId, channel.label);
  meta.items[0].statistics = { videoCount: "0" };
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  let playlist = jsonResponse({ error: { errors: [{ reason: "playlistNotFound" }] } }, 404);
  const calls = stubFetch({
    "/channels?": jsonResponse(meta),
    "/playlistItems?": () => playlist,
  });
  const service = makeService({ ttls: { uploads: 1000 } });

  const empty = await service.getIntelligence([channel]);
  assert.deepStrictEqual(empty.failedFeeds, []);
  assert.deepStrictEqual(empty.channels[0].videos, []);
  assert.equal(empty.channels[0].source, "api");
  assert.equal(calls.length, 2, "an empty channel should skip RSS");
  assert.ok(new URL(calls[0]).searchParams.get("part").split(",").includes("statistics"));

  playlist = jsonResponse(playlistItems("new-upload", "First public upload"));
  await service.getChannelFeed(channel);
  assert.equal(calls.length, 2, "cache the empty result for the upload TTL");
  now += 1000;
  const recovered = await service.getChannelFeed(channel);
  assert.equal(recovered.videos[0].id, "new-upload");
});

test("a missing playlist on a channel with public uploads still falls back to RSS", async () => {
  const channel = CHANNELS[0];
  const meta = channelMeta(channel.channelId, channel.label);
  meta.items[0].statistics = { videoCount: "4" };
  stubFetch({
    "/channels?": jsonResponse(meta),
    "/playlistItems?": jsonResponse({ error: { errors: [{ reason: "playlistNotFound" }] } }, 404),
    "feeds/videos.xml": xmlResponse(rssFeed(channel.label, "rss-upload")),
  });

  const feed = await makeService().getChannelFeed(channel);
  assert.equal(feed.source, "rss");
  assert.equal(feed.videos[0].id, "rss-upload");
});

test("unresolved handles share an attempt and retry after the failure cache expires", async (t) => {
  const channel = { ...CHANNELS[0], channelId: "" };
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  let resolved = false;
  const calls = stubFetch({
    forHandle: () => jsonResponse({ items: resolved ? [{ id: CHANNELS[0].channelId }] : [] }),
    forUsername: jsonResponse({ items: [] }),
    "/channels?": jsonResponse(channelMeta(CHANNELS[0].channelId, channel.label)),
    "/playlistItems?": jsonResponse(playlistItems("vid-a", "An upload")),
  });
  const warnings = [];
  const service = makeService({ ttls: { feedFailure: 1000 }, logger: { warn: (message) => warnings.push(message) } });

  const request = () => assert.rejects(service.getChannelFeed(channel), { reason: FAILURE_REASONS.CHANNEL_ID_UNRESOLVED });
  await Promise.all([request(), request()]);
  resolved = true;
  await request();
  assert.equal(calls.length, 2);
  assert.equal(warnings.length, 1);

  now += 1000;
  assert.equal((await service.getChannelFeed(channel)).videos[0].id, "vid-a");
});

test("correcting a configured channel ID bypasses its cached failure", async () => {
  const channel = CHANNELS[0];
  const correctedId = CHANNELS[1].channelId;
  const calls = stubFetch({
    "feeds/videos.xml": (url) => url.includes(correctedId)
      ? xmlResponse(rssFeed(channel.label, "corrected-upload"))
      : xmlResponse("", 404),
  });
  const service = makeService({ apiKey: "" });

  await assert.rejects(service.getChannelFeed(channel), { reason: FAILURE_REASONS.RSS_FAILED });
  const feed = await service.getChannelFeed({ ...channel, channelId: correctedId });
  assert.equal(feed.channelId, correctedId);
  assert.equal(feed.videos[0].id, "corrected-upload");
  assert.equal(calls.length, 2);
});

/* ── E. One channel fails, the others work ─────────────────────────────── */

test("E: one broken channel does not take the other channels down", async () => {
  stubFetch({
    "feeds/videos.xml": (url) =>
      url.includes("UCaaa") ? xmlResponse("", 404) : xmlResponse(rssFeed("CryptosRUs", "vid-b")),
  });

  const payload = await makeService({ apiKey: "" }).getIntelligence();

  assert.equal(payload.videos.length, 1);
  assert.equal(payload.videos[0].channelLabel, "CryptosRUs");
  assert.equal(payload.failedFeeds.length, 1);
  assert.equal(payload.failedFeeds[0].label, "StockMoe");
});

/* ── F/G/H/I. Live, upcoming and normal-upload classification ──────────── */

function stubApiWithStatuses(items) {
  stubFetch({
    "/channels?": (url) =>
      jsonResponse(channelMeta(url.includes("UCaaa") ? "UCaaaaaaaaaaaaaaaaaaaaaa" : "UCbbbbbbbbbbbbbbbbbbbbbb", "Chan")),
    "/playlistItems?": (url) =>
      jsonResponse(playlistItems(url.includes("UUaaa") ? "vid-a" : "vid-b", "Some video")),
    "/videos?": jsonResponse({ items }),
  });
}

test("F: no live streams yields empty live/upcoming lists, not an error", async () => {
  stubApiWithStatuses([
    { id: "vid-a", snippet: { title: "Upload A", liveBroadcastContent: "none", publishedAt: "2026-08-01T10:00:00Z", thumbnails: {} } },
    { id: "vid-b", snippet: { title: "Upload B", liveBroadcastContent: "none", publishedAt: "2026-08-01T09:00:00Z", thumbnails: {} } },
  ]);

  const payload = await makeService().getIntelligence();

  assert.deepEqual(payload.live, []);
  assert.deepEqual(payload.upcoming, []);
  assert.equal(payload.failedFeeds.length, 0);
  assert.equal(payload.videos.length, 2);
});

test("G: a channel that is live is reported with viewers and actual start time", async () => {
  stubApiWithStatuses([
    {
      id: "vid-a",
      snippet: { title: "Live macro stream", liveBroadcastContent: "live", publishedAt: "2026-08-12T08:00:00Z", thumbnails: {} },
      liveStreamingDetails: { actualStartTime: "2026-08-12T08:05:00Z", concurrentViewers: "1420" },
    },
    { id: "vid-b", snippet: { title: "Upload B", liveBroadcastContent: "none", publishedAt: "2026-08-01T09:00:00Z", thumbnails: {} } },
  ]);

  const payload = await makeService().getIntelligence();

  assert.equal(payload.live.length, 1);
  assert.equal(payload.live[0].id, "vid-a");
  assert.equal(payload.live[0].title, "Live macro stream");
  assert.equal(payload.live[0].concurrentViewers, 1420);
  assert.equal(payload.live[0].actualStartTime, "2026-08-12T08:05:00.000Z");
  assert.equal(payload.live[0].channelLabel, "StockMoe");
  assert.equal(payload.upcoming.length, 0);
});

test("H: a scheduled stream is reported as upcoming with its start time", async () => {
  stubApiWithStatuses([
    {
      id: "vid-a",
      snippet: { title: "Scheduled FOMC review", liveBroadcastContent: "upcoming", publishedAt: "2026-08-11T08:00:00Z", thumbnails: {} },
      liveStreamingDetails: { scheduledStartTime: "2026-08-13T18:00:00Z" },
    },
    { id: "vid-b", snippet: { title: "Upload B", liveBroadcastContent: "none", publishedAt: "2026-08-01T09:00:00Z", thumbnails: {} } },
  ]);

  const payload = await makeService().getIntelligence();

  assert.equal(payload.upcoming.length, 1);
  assert.equal(payload.upcoming[0].id, "vid-a");
  assert.equal(payload.upcoming[0].scheduledStartTime, "2026-08-13T18:00:00.000Z");
  assert.equal(payload.live.length, 0);
});

test("H: upcoming streams are ordered by soonest scheduled start", async () => {
  stubApiWithStatuses([
    {
      id: "vid-a",
      snippet: { title: "Later", liveBroadcastContent: "upcoming", publishedAt: "2026-08-11T08:00:00Z", thumbnails: {} },
      liveStreamingDetails: { scheduledStartTime: "2026-08-20T18:00:00Z" },
    },
    {
      id: "vid-b",
      snippet: { title: "Sooner", liveBroadcastContent: "upcoming", publishedAt: "2026-08-10T08:00:00Z", thumbnails: {} },
      liveStreamingDetails: { scheduledStartTime: "2026-08-13T18:00:00Z" },
    },
  ]);

  const payload = await makeService().getIntelligence();

  assert.deepEqual(payload.upcoming.map((video) => video.title), ["Sooner", "Later"]);
});

test("I: a finished stream is a normal upload again, even before the flag clears", async () => {
  stubApiWithStatuses([
    {
      id: "vid-a",
      snippet: { title: "Yesterday's stream", liveBroadcastContent: "live", publishedAt: "2026-08-11T08:00:00Z", thumbnails: {} },
      liveStreamingDetails: { actualStartTime: "2026-08-11T08:05:00Z", actualEndTime: "2026-08-11T10:00:00Z" },
    },
    { id: "vid-b", snippet: { title: "Upload B", liveBroadcastContent: "none", publishedAt: "2026-08-01T09:00:00Z", thumbnails: {} } },
  ]);

  const payload = await makeService().getIntelligence();

  assert.equal(payload.live.length, 0);
  assert.equal(payload.videos.length, 2);
  assert.equal(payload.videos.every((video) => video.state === "video"), true);
});

test("I: uploads still render when only the live-status lookup fails", async () => {
  stubFetch({
    "/channels?": (url) =>
      jsonResponse(channelMeta(url.includes("UCaaa") ? "UCaaaaaaaaaaaaaaaaaaaaaa" : "UCbbbbbbbbbbbbbbbbbbbbbb", "Chan")),
    "/playlistItems?": (url) =>
      jsonResponse(playlistItems(url.includes("UUaaa") ? "vid-a" : "vid-b", "Some video")),
    "/videos?": jsonResponse({ error: { message: "boom", errors: [{ reason: "backendError" }] } }, 500),
  });

  const payload = await makeService().getIntelligence();

  assert.equal(payload.videos.length, 2);
  assert.equal(payload.failedFeeds.length, 0);
  assert.equal(payload.meta.liveDetection, "degraded");
});

/* ── Channel ID resolution and secret hygiene ──────────────────────────── */

test("an unknown channel ID is resolved through channels.list, not by scraping", async () => {
  const calls = stubFetch({
    "forHandle": jsonResponse({ items: [{ id: "UCcccccccccccccccccccccc" }] }),
    "/channels?part=snippet": jsonResponse(channelMeta("UCcccccccccccccccccccccc", "Resolved")),
    "/playlistItems?": jsonResponse(playlistItems("vid-c", "An upload")),
    "/videos?": jsonResponse({ items: [] }),
  });

  const service = makeService({
    channels: [{ handle: "stockmoe", label: "StockMoe", category: "Stocks", channelId: "" }],
  });
  const payload = await service.getIntelligence();

  assert.equal(payload.channels[0].channelId, "UCcccccccccccccccccccccc");
  assert.ok(calls.some((url) => url.includes("forHandle=%40stockmoe")));
  assert.ok(calls.every((url) => !/youtube\.com\/@/.test(url)));
});

test("failures surfaced to the browser carry no API key or request URL", async () => {
  stubFetch({
    "/channels?": jsonResponse({ error: { message: "key=super-secret leaked", errors: [{ reason: "keyInvalid" }] } }, 400),
    "feeds/videos.xml": xmlResponse("", 500),
  });

  const payload = await makeService({ apiKey: "super-secret" }).getIntelligence();
  const serialized = JSON.stringify(payload);

  assert.ok(!serialized.includes("super-secret"), "the API key must never reach the client payload");
  assert.ok(!serialized.includes("googleapis.com"), "request URLs must stay server-side");
  assert.equal(payload.failedFeeds.length, 2);
});

test("redactKey strips the key from any URL before it is logged", () => {
  assert.equal(
    redactKey("https://www.googleapis.com/youtube/v3/videos?id=abc&key=SECRET123"),
    "https://www.googleapis.com/youtube/v3/videos?id=abc&key=[redacted]",
  );
});

/* ── Channel config ────────────────────────────────────────────────────── */

test("channel ID overrides parse from both JSON and key=value form", () => {
  assert.deepEqual(parseChannelIdOverrides('{"stockmoe":"UCaaaaaaaaaaaaaaaaaaaaaa"}'), {
    stockmoe: "UCaaaaaaaaaaaaaaaaaaaaaa",
  });
  assert.deepEqual(parseChannelIdOverrides("stockmoe=UCaaaaaaaaaaaaaaaaaaaaaa,@cryptosrus:UCbbbbbbbbbbbbbbbbbbbbbb"), {
    stockmoe: "UCaaaaaaaaaaaaaaaaaaaaaa",
    cryptosrus: "UCbbbbbbbbbbbbbbbbbbbbbb",
  });
});

test("malformed channel ID overrides are dropped, not thrown", () => {
  assert.deepEqual(parseChannelIdOverrides("stockmoe=not-a-channel-id"), {});
  assert.deepEqual(parseChannelIdOverrides("{broken json"), {});
  assert.deepEqual(parseChannelIdOverrides(""), {});
});

test("resolveYoutubeChannels applies overrides over the static config", () => {
  const resolved = resolveYoutubeChannels("stockmoe=UCaaaaaaaaaaaaaaaaaaaaaa");
  const stockmoe = resolved.find((channel) => channel.handle === "stockmoe");
  assert.equal(stockmoe.channelId, "UCaaaaaaaaaaaaaaaaaaaaaa");
  assert.equal(resolved.length, YOUTUBE_CHANNELS.length, "every configured channel is preserved");
});

test("settleWithLimit keeps order, isolates failures and caps calls in flight", async () => {
  const { settleWithLimit } = require("../src/services/youtube");
  let inFlight = 0;
  let peak = 0;
  const items = Array.from({ length: 40 }, (_, i) => i);
  const results = await settleWithLimit(items, 5, async (item) => {
    inFlight += 1; peak = Math.max(peak, inFlight);
    await new Promise((resolve) => setImmediate(resolve));
    inFlight -= 1;
    if (item === 7) throw new Error("boom");
    return item * 2;
  });
  assert.equal(peak, 5);
  assert.equal(results.length, 40);
  assert.deepEqual(results[3], { status: "fulfilled", value: 6 });
  assert.equal(results[7].status, "rejected");
  assert.deepEqual(await settleWithLimit([], 5, async () => 1), []);
});

test("application quota reserves units for live video checks across service instances", async () => {
  const cache = new MemoryCache();
  const options = { cache, apiKey: "test-key", dailyBudget: 3, liveReserve: 1 };
  const first = new YouTubeIntelligenceService(options);
  const second = new YouTubeIntelligenceService(options);
  let calls = 0;
  first.fetchWithTimeout = second.fetchWithTimeout = async () => {
    calls++;
    return { ok: true, json: async () => ({ items: [] }) };
  };
  await first.apiRequest("channels", {});
  await first.apiRequest("playlistItems", {});
  await assert.rejects(second.apiRequest("playlistItems", {}), /YouTube API quota exhausted/);
  await second.apiRequest("videos", {});
  await assert.rejects(second.apiRequest("videos", {}), /YouTube API quota exhausted/);
  assert.equal(calls, 3);
  assert.equal(first.quotaHealth().used, 3);
});

/* ── Per-video status cache: finished videos are not re-checked ─────────── */

function statusService(handler) {
  const calls = [];
  const realFetch = global.fetch;
  global.fetch = async (url) => {
    const ids = new URL(String(url)).searchParams.get("id").split(",");
    calls.push(ids);
    return handler(ids);
  };
  const service = new YouTubeIntelligenceService({
    cache: new MemoryCache(),
    apiKey: "KEY",
    channels: [],
    logger: SILENT_LOGGER,
  });
  return { service, calls, restore: () => { global.fetch = realFetch; } };
}

function statusItem(id, flag, live) {
  return { id, snippet: { title: id, liveBroadcastContent: flag, thumbnails: {} }, liveStreamingDetails: live };
}

test("statuses: a finished upload is looked up once; live streams are re-checked", async (t) => {
  const { service, calls, restore } = statusService((ids) =>
    jsonResponse({ items: ids.filter((id) => id !== "gone").map((id) => statusItem(id, id === "liveone" ? "live" : "none", id === "liveone" ? { concurrentViewers: "12" } : undefined)) }));
  t.after(restore);

  const first = await service.getVideoStatuses(["done1", "done2", "liveone", "gone"]);
  assert.equal(first.liveone.state, "live");
  assert.equal(first.done1.state, "video");
  assert.equal("gone" in first, false);
  assert.deepEqual(calls, [["done1", "done2", "gone", "liveone"]]);

  // A different view asking for a subset costs nothing.
  await service.getVideoStatuses(["done1"]);
  assert.equal(calls.length, 1);

  // After the live TTL only the live stream is asked about again.
  for (const entry of service.videoStatuses.values()) {
    if (entry.status?.state === "live") entry.expiresAt = 0;
  }
  const again = await service.getVideoStatuses(["done1", "done2", "liveone", "gone", "newone"]);
  assert.deepEqual(calls[1], ["liveone", "newone"]);
  assert.equal(again.newone.state, "video");
  assert.equal(service.statusTtl(again.done1) >= 7 * 24 * 3600e3, true);
  assert.equal(service.statusTtl(again.liveone), 2 * 60 * 1000);
});

test("statuses: a failed lookup keeps serving the statuses already known", async (t) => {
  let fail = false;
  const { service, restore } = statusService((ids) =>
    fail
      ? jsonResponse({ error: { message: "boom", errors: [{ reason: "backendError" }] } }, 500)
      : jsonResponse({ items: ids.map((id) => statusItem(id, id === "liveone" ? "live" : "none")) }));
  t.after(restore);

  await service.getVideoStatuses(["done1", "liveone"]);
  fail = true;
  for (const entry of service.videoStatuses.values()) entry.expiresAt = 0;
  const statuses = await service.getVideoStatuses(["done1", "liveone"]);
  assert.equal(statuses.done1.state, "video");
  assert.equal(statuses.liveone.state, "live");
});

test("statuses: an upcoming stream far from its start is checked less often", () => {
  const service = new YouTubeIntelligenceService({ cache: new MemoryCache(), apiKey: "KEY", channels: [], logger: SILENT_LOGGER });
  const soon = { state: "upcoming", scheduledStartTime: new Date(Date.now() + 30 * 60e3).toISOString() };
  const later = { state: "upcoming", scheduledStartTime: new Date(Date.now() + 2 * 24 * 3600e3).toISOString() };
  assert.equal(service.statusTtl(soon), 2 * 60 * 1000);
  assert.equal(service.statusTtl(later), 30 * 60 * 1000);
  assert.equal(service.statusTtl(null), 24 * 3600e3);
});
