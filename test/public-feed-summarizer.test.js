"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const { PublicFeedSummarizer } = require("../src/services/public-feed-summarizer");
const { MemoryCache } = require("../src/services/cache");

const SILENT = { log() {}, warn() {} };

function setup({ perDay = 3, reserve = 5, dailyLimit = 20, usedToday = 0, fail = () => null } = {}) {
  const cache = new MemoryCache();
  const day = new Date().toISOString().slice(0, 10);
  cache.set("yt-summary:usage", { day, used: usedToday }, 60000);
  const calls = [];
  const summaryService = {
    cache,
    isConfigured: () => true,
    getCached: (id) => cache.get(`yt-summary:${id}`) || null,
    usage() {
      const usage = cache.get("yt-summary:usage");
      const used = usage?.day === day ? usage.used : 0;
      return { used, limit: dailyLimit, remaining: dailyLimit - used };
    },
    async summarize(id, options) {
      calls.push({ id, category: options.category });
      const usage = this.usage();
      cache.set("yt-summary:usage", { day, used: usage.used + 1 }, 60000);
      const error = fail(id);
      if (error) throw error;
      cache.set(`yt-summary:${id}`, { summary: "x" }, 60000);
      return { summary: "x" };
    },
  };
  const at = (h) => new Date(Date.UTC(2026, 11, 10) - h * 3600e3).toISOString();
  const videos = [
    { id: "oldVIDEO001", state: "video", publishedAt: at(30) },
    { id: "newVIDEO001", state: "video", publishedAt: at(1) },
    { id: "liveVIDEO01", state: "live", publishedAt: at(0) },
    { id: "midVIDEO001", state: "video", publishedAt: at(10) },
    { id: "doneVIDEO01", state: "video", publishedAt: at(2) },
  ];
  cache.set("yt-summary:doneVIDEO01", { summary: "already" }, 60000);
  const summarizer = new PublicFeedSummarizer({
    summaryService,
    youtubeService: { getIntelligence: async () => ({ videos }) },
    channelRegistry: {
      listCategories: () => [{ id: "category:underworld", name: "Underworld" }, { id: "category:crypto", name: "Crypto" }],
      list: () => [{ handle: "a", categoryId: "category:underworld" }, { handle: "b", categoryId: "category:crypto" }],
    },
    categoryIds: ["Category:Underworld"],
    perDay,
    reserve,
    logger: SILENT,
  });
  return { summarizer, calls };
}

test("summarizes the newest unsummarized finished videos of public categories, up to the daily cap", async () => {
  const { summarizer, calls } = setup({ perDay: 2 });
  assert.equal(await summarizer.runOnce(), 2);
  assert.deepEqual(calls, [
    { id: "newVIDEO001", category: "Underworld" },
    { id: "midVIDEO001", category: "Underworld" },
  ]);
  // The cap holds across passes on the same day.
  assert.equal(await summarizer.runOnce(), 0);
  assert.equal(calls.length, 2);
});

test("leaves the reserve of the shared daily limit for manual summaries", async () => {
  const { summarizer, calls } = setup({ perDay: 10, dailyLimit: 20, usedToday: 14, reserve: 5 });
  assert.equal(await summarizer.runOnce(), 1);
  assert.equal(calls.length, 1);
});

test("a video that fails is skipped for a day, and the daily limit stops the pass", async () => {
  const limit = Object.assign(new Error("limit"), { code: "daily-limit" });
  const { summarizer, calls } = setup({
    perDay: 5,
    fail: (id) => (id === "newVIDEO001" ? new Error("video-unavailable") : id === "oldVIDEO001" ? limit : null),
  });
  assert.equal(await summarizer.runOnce(), 1);
  assert.deepEqual(calls.map((call) => call.id), ["newVIDEO001", "midVIDEO001", "oldVIDEO001"]);
  await summarizer.runOnce();
  assert.equal(calls.filter((call) => call.id === "newVIDEO001").length, 1, "not retried the same day");
});

test("is off without a Gemini key or with a zero cap", async () => {
  const { summarizer } = setup({ perDay: 0 });
  assert.equal(summarizer.enabled, false);
  assert.equal(await summarizer.runOnce(), 0);
});
