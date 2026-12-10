"use strict";

// /api/public-feeds: allow-listed YouTube categories and X templates, narrowed
// and readable cross-origin without a session — while every neighbouring route
// still answers 401 on a locked site.

const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const fs = require("node:fs");

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "md-public-feeds-"));
process.env.MARKET_DASHBOARD_LOGIN_PASSWORD = "a-long-enough-test-password";
delete process.env.ADMIN_API_KEY;
delete process.env.PUBLIC_FEED_YOUTUBE_CATEGORIES;
delete process.env.PUBLIC_FEED_X_TEMPLATES;
delete process.env.PUBLIC_FEED_ORIGINS;

const { createApp } = require("../src/app");
const { narrowVideoFeed, narrowPostFeed, narrowSummary } = require("../src/services/public-feeds");

const originalFetch = global.fetch;
let server;
let base;

test.before(async () => {
  server = http.createServer(createApp());
  await new Promise((resolve) => server.listen(0, resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  // Sever every upstream call; only the loopback app is reachable.
  global.fetch = async (input, init) => {
    const url = String(typeof input === "string" ? input : input?.url || "");
    if (url.startsWith(base)) return originalFetch(input, init);
    throw new Error("upstream down");
  };
});

test.after(async () => {
  global.fetch = originalFetch;
  await new Promise((resolve) => server.close(resolve));
});

test("the index lists only the allow-listed feeds, without a session", async () => {
  const response = await fetch(`${base}/api/public-feeds`, { headers: { Origin: "https://archaeo.example" } });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), "*");
  const body = await response.json();
  const ids = body.feeds.map((feed) => `${feed.kind}:${feed.id}`);
  assert.ok(ids.includes("youtube:category:underworld"), ids.join(", "));
  assert.ok(ids.includes("x:conspiracy"), ids.join(", "));
  assert.equal(ids.length, 2);
});

test("the Underworld feed answers with a narrowed shape even when upstream is down", async () => {
  const response = await fetch(`${base}/api/public-feeds/youtube/category%3Aunderworld`);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual(Object.keys(body).sort(), ["generatedAt", "id", "kind", "liveDetection", "name", "videos"]);
  assert.equal(body.name, "Underworld");
  assert.ok(Array.isArray(body.videos));
});

test("the Conspiracy X feed answers with a narrowed shape", async () => {
  const response = await fetch(`${base}/api/public-feeds/x/conspiracy`);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual(Object.keys(body).sort(), ["generatedAt", "id", "kind", "name", "posts"]);
  assert.ok(Array.isArray(body.posts));
});

test("feeds that are not allow-listed are 404, and writes stay locked", async () => {
  assert.equal((await fetch(`${base}/api/public-feeds/youtube/category%3Acrypto`)).status, 404);
  assert.equal((await fetch(`${base}/api/public-feeds/x/markets`)).status, 404);
  assert.equal((await fetch(`${base}/api/public-feeds/x/conspiracy`, { method: "POST" })).status, 401);
  assert.equal((await fetch(`${base}/api/youtube/channels`)).status, 401);
  assert.equal((await fetch(`${base}/api/x/accounts?template=conspiracy`)).status, 401);
});

test("the CORS preflight is answered without a session", async () => {
  const response = await fetch(`${base}/api/public-feeds/x/conspiracy`, { method: "OPTIONS" });
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("access-control-allow-origin"), "*");
  assert.equal(response.headers.get("access-control-allow-credentials"), null);
});

test("videos are narrowed to display fields", () => {
  const feed = narrowVideoFeed(
    {
      videos: [
        {
          id: "abcDEF12345",
          title: "  A   title ",
          channelLabel: "Mike Wanders",
          thumbnail: "javascript:alert(1)",
          publishedAt: "2026-12-01T10:00:00Z",
          state: "video",
          statusSource: "api",
          channelCategoryId: "category:underworld",
        },
        { id: "", title: "no id" },
      ],
      failedFeeds: [{ handle: "x", reason: "quota" }],
      meta: { quotaCoolingDown: true, generatedAt: "2026-12-01T11:00:00Z" },
    },
    { id: "category:underworld", name: "Underworld" },
  );
  assert.equal(feed.videos.length, 1);
  assert.deepEqual(feed.videos[0], {
    videoId: "abcDEF12345",
    title: "A title",
    channelName: "Mike Wanders",
    channelHandle: null,
    thumbnail: "https://img.youtube.com/vi/abcDEF12345/hqdefault.jpg",
    publishedAt: "2026-12-01T10:00:00.000Z",
    state: "video",
    scheduledStartTime: null,
    viewerCount: null,
    hasSummary: false,
    watchUrl: "https://www.youtube.com/watch?v=abcDEF12345",
  });
  assert.equal("failedFeeds" in feed, false);
  assert.equal("meta" in feed, false);
  assert.equal(feed.liveDetection, "unavailable");
});

test("live and upcoming streams lead the feed with their details, and summaries are flagged", () => {
  const uploads = Array.from({ length: 70 }, (_, i) => ({
    id: `upload${String(i).padStart(5, "0")}`,
    title: `Upload ${i}`,
    channelHandle: "@MikeWanders",
    state: "video",
    publishedAt: new Date(Date.UTC(2026, 10, 30) - i * 3600e3).toISOString(),
  }));
  const live = { id: "liveVIDEO01", title: "Live", channelHandle: "bad handle!", state: "live", concurrentViewers: "1520", scheduledStartTime: "2026-12-01T09:00:00Z" };
  const upcoming = { id: "soonVIDEO01", title: "Soon", state: "upcoming", scheduledStartTime: "2026-12-03T18:00:00Z", concurrentViewers: 9 };
  const feed = narrowVideoFeed(
    { videos: [...uploads, live, upcoming], live: [live], upcoming: [upcoming], meta: { liveDetection: "api" } },
    { id: "category:underworld", name: "Underworld" },
    { hasSummary: (id) => id === "upload00002" || id === "liveVIDEO01" },
  );
  assert.equal(feed.videos.length, 60);
  assert.deepEqual(feed.videos.slice(0, 3).map((video) => video.videoId), ["liveVIDEO01", "soonVIDEO01", "upload00000"]);
  assert.equal(feed.videos[0].viewerCount, 1520);
  assert.equal(feed.videos[0].channelHandle, null);
  assert.equal(feed.videos[0].hasSummary, false, "a live stream has no finished summary");
  assert.equal(feed.videos[1].scheduledStartTime, "2026-12-03T18:00:00.000Z");
  assert.equal(feed.videos[1].viewerCount, null);
  assert.equal(feed.videos[2].channelHandle, "MikeWanders");
  assert.equal(feed.videos[4].hasSummary, true);
  assert.equal(feed.videos[3].hasSummary, false);
  assert.equal(new Set(feed.videos.map((video) => video.videoId)).size, 60, "no duplicates");
  assert.equal(feed.liveDetection, "api");
});

test("summaries are narrowed to text and date", () => {
  assert.equal(narrowSummary(null), null);
  assert.equal(narrowSummary({ summary: "  " }), null);
  assert.deepEqual(
    narrowSummary({ videoId: "x", summary: " TL;DR: hi ", truncated: true, model: "gemini-x", generatedAt: "2026-12-01T00:00:00Z", cached: true }),
    { text: "TL;DR: hi", truncated: true, generatedAt: "2026-12-01T00:00:00.000Z" },
  );
});

test("the summary endpoint serves only cached summaries of the feed's own videos", async () => {
  const express = require("express");
  const { createPublicFeedsRouter } = require("../src/routes/public-feeds");
  const generated = [];
  const app = express();
  app.use(
    "/feeds",
    createPublicFeedsRouter({
      youtubeService: {
        getIntelligence: async () => ({ videos: [{ id: "inFEED00001", state: "video" }, { id: "inFEED00002", state: "video" }] }),
      },
      channelRegistry: {
        list: () => [],
        listCategories: () => [{ id: "category:underworld", name: "Underworld" }, { id: "category:crypto", name: "Crypto" }],
      },
      summaryService: {
        getCached: (id) => (id === "inFEED00001" ? { summary: "TL;DR: tunnels", model: "secret-model", generatedAt: "2026-12-01T00:00:00Z" } : null),
        summarize: async (id) => generated.push(id),
      },
      youtubeCategories: ["category:underworld"],
      xTemplates: [],
      allowedOrigins: ["*"],
    }),
  );
  const local = app.listen(0);
  await new Promise((resolve) => local.once("listening", resolve));
  try {
    const url = `http://127.0.0.1:${local.address().port}/feeds/youtube`;
    const hit = await originalFetch(`${url}/category%3Aunderworld/summaries/inFEED00001`);
    assert.equal(hit.status, 200);
    assert.deepEqual(await hit.json(), {
      videoId: "inFEED00001",
      summary: { text: "TL;DR: tunnels", truncated: false, generatedAt: "2026-12-01T00:00:00.000Z" },
    });
    const miss = await originalFetch(`${url}/category%3Aunderworld/summaries/inFEED00002`);
    assert.deepEqual(await miss.json(), { videoId: "inFEED00002", summary: null });
    assert.equal((await originalFetch(`${url}/category%3Aunderworld/summaries/notINfeed01`)).status, 404);
    assert.equal((await originalFetch(`${url}/category%3Acrypto/summaries/inFEED00001`)).status, 404);
    assert.equal((await originalFetch(`${url}/category%3Aunderworld/summaries/bad`)).status, 400);
    const list = await (await originalFetch(`${url}/category%3Aunderworld`)).json();
    assert.deepEqual(list.videos.map((video) => video.hasSummary), [true, false]);
    assert.deepEqual(generated, [], "Gemini is never asked");
  } finally {
    await new Promise((resolve) => local.close(resolve));
  }
});

test("the summary endpoint is public on a locked site", async () => {
  const response = await fetch(`${base}/api/public-feeds/youtube/category%3Aunderworld/summaries/abcDEF12345`);
  // Upstream is down, so the video is not in the feed: 404, not 401.
  assert.equal(response.status, 404);
});

test("posts keep only x.com links and display fields", () => {
  const feed = narrowPostFeed({ id: "conspiracy", name: "Conspiracy" }, [
    { id: "1", text: "hello", url: "https://x.com/someone/status/1", handle: "someone", label: "Some One", provider: "api" },
    { id: "2", text: "bad", url: "https://evil.example/status/2", handle: "someone" },
  ]);
  assert.equal(feed.posts.length, 1);
  assert.deepEqual(Object.keys(feed.posts[0]).sort(), ["handle", "id", "image", "name", "publishedAt", "text", "url"]);
  assert.equal(feed.posts[0].image, null);
});

test("a configured origin with a trailing slash still matches the browser's Origin", async () => {
  const express = require("express");
  const { createPublicFeedsRouter } = require("../src/routes/public-feeds");
  const app = express();
  app.use(
    "/feeds",
    createPublicFeedsRouter({
      youtubeCategories: [],
      xTemplates: [],
      allowedOrigins: [" https://Archaeo.example/ "],
    }),
  );
  const local = app.listen(0);
  await new Promise((resolve) => local.once("listening", resolve));
  try {
    const url = `http://127.0.0.1:${local.address().port}/feeds`;
    const ok = await originalFetch(url, { method: "OPTIONS", headers: { Origin: "https://archaeo.example" } });
    assert.equal(ok.headers.get("access-control-allow-origin"), "https://archaeo.example");
    const other = await originalFetch(url, { method: "OPTIONS", headers: { Origin: "https://evil.example" } });
    assert.equal(other.headers.get("access-control-allow-origin"), null);
    const scheme = await originalFetch(url, { method: "OPTIONS", headers: { Origin: "http://archaeo.example" } });
    assert.equal(scheme.headers.get("access-control-allow-origin"), null);
  } finally {
    await new Promise((resolve) => local.close(resolve));
  }
});
