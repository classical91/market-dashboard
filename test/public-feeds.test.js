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
const { narrowVideoFeed, narrowPostFeed } = require("../src/services/public-feeds");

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
  assert.deepEqual(Object.keys(body).sort(), ["generatedAt", "id", "kind", "name", "videos"]);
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
    thumbnail: "https://img.youtube.com/vi/abcDEF12345/hqdefault.jpg",
    publishedAt: "2026-12-01T10:00:00.000Z",
    state: "video",
    watchUrl: "https://www.youtube.com/watch?v=abcDEF12345",
  });
  assert.equal("failedFeeds" in feed, false);
  assert.equal("meta" in feed, false);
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
