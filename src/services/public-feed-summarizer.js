"use strict";

// Summarizes new videos in the public YouTube feeds (Archaeo's Media page)
// in the background, so their Summary buttons appear without anyone pressing
// Summarize in YouTube Intelligence first.
//
// Spending is bounded three ways: only finished videos in the allow-listed
// public categories, at most `perDay` a day (PUBLIC_FEED_AUTO_SUMMARIES, 0
// turns it off), and never below `reserve` summaries left in the shared
// GEMINI_SUMMARY_DAILY_LIMIT, so manual Summarize clicks keep working. One
// video at a time, newest first; a video that fails is not retried for a day.

const DAY = 24 * 60 * 60 * 1000;
const USAGE_KEY = "public-feed-summaries:usage";

class PublicFeedSummarizer {
  constructor({
    summaryService,
    youtubeService,
    channelRegistry,
    resolveChannels,
    categoryIds = [],
    perDay = 8,
    reserve = 5,
    intervalMs = 30 * 60 * 1000,
    logger = console,
  } = {}) {
    this.summaryService = summaryService;
    this.youtubeService = youtubeService;
    this.channelRegistry = channelRegistry;
    this.resolveChannels = resolveChannels || ((channels) => channels);
    this.categoryIds = new Set(categoryIds.map((id) => String(id).trim().toLowerCase()).filter(Boolean));
    this.perDay = Math.max(0, Math.floor(Number(perDay) || 0));
    this.reserve = Math.max(0, Math.floor(Number(reserve) || 0));
    this.intervalMs = Math.max(60 * 1000, Number(intervalMs) || 0);
    this.logger = logger;
    this.failedUntil = new Map();
    this.timer = null;
    this.running = null;
  }

  get enabled() {
    return Boolean(this.perDay && this.categoryIds.size && this.summaryService?.isConfigured?.());
  }

  start() {
    if (!this.enabled) {
      this.logger?.log?.("[PublicFeedSummarizer] Off (needs GEMINI_API_KEY and PUBLIC_FEED_AUTO_SUMMARIES > 0)");
      return;
    }
    if (this.timer) return;
    // First pass shortly after boot, once the feeds have had a chance to warm.
    const kick = setTimeout(() => this.runOnce(), 60 * 1000);
    kick.unref?.();
    this.timer = setInterval(() => this.runOnce(), this.intervalMs);
    this.timer.unref?.();
    this.logger?.log?.(`[PublicFeedSummarizer] Summarizing up to ${this.perDay} public-feed videos a day`);
  }

  stop() {
    clearInterval(this.timer);
    this.timer = null;
  }

  todayUsed() {
    const day = new Date().toISOString().slice(0, 10);
    const usage = this.summaryService.cache?.get?.(USAGE_KEY);
    return { day, used: usage?.day === day ? usage.used : 0 };
  }

  charge() {
    const { day, used } = this.todayUsed();
    this.summaryService.cache?.set?.(USAGE_KEY, { day, used: used + 1 }, 2 * DAY);
  }

  /** Videos still needing a summary, newest first, with their category name. */
  async candidates() {
    const categories = this.channelRegistry
      .listCategories()
      .filter((category) => this.categoryIds.has(String(category.id).toLowerCase()));
    const now = Date.now();
    const out = [];
    for (const category of categories) {
      const channels = this.channelRegistry.list().filter((channel) => channel.categoryId === category.id);
      if (!channels.length) continue;
      const payload = await this.youtubeService.getIntelligence(this.resolveChannels(channels));
      (Array.isArray(payload?.videos) ? payload.videos : []).forEach((video) => {
        const id = String(video?.id || "");
        if (!/^[A-Za-z0-9_-]{11}$/.test(id) || video.state !== "video") return;
        if ((this.failedUntil.get(id) || 0) > now) return;
        if (this.summaryService.getCached(id)) return;
        out.push({ id, publishedAt: Date.parse(video.publishedAt) || 0, category: category.name });
      });
    }
    const seen = new Set();
    return out
      .sort((a, b) => b.publishedAt - a.publishedAt)
      .filter((item) => !seen.has(item.id) && seen.add(item.id));
  }

  /** One pass. Returns how many summaries it generated. */
  runOnce() {
    if (!this.running) {
      this.running = this.pass().finally(() => {
        this.running = null;
      });
    }
    return this.running;
  }

  async pass() {
    if (!this.enabled) return 0;
    let made = 0;
    try {
      const queue = await this.candidates();
      for (const item of queue) {
        if (this.todayUsed().used >= this.perDay) break;
        if (this.summaryService.usage().remaining <= this.reserve) break;
        this.charge();
        try {
          await this.summaryService.summarize(item.id, { category: item.category });
          made += 1;
        } catch (error) {
          this.failedUntil.set(item.id, Date.now() + DAY);
          this.logger?.warn?.(`[PublicFeedSummarizer] ${item.id}: ${error.message}`);
          if (error.code === "daily-limit" || error.code === "rate-limited" || error.code === "not-configured") break;
        }
      }
    } catch (error) {
      this.logger?.warn?.(`[PublicFeedSummarizer] pass failed: ${error.message}`);
    }
    if (made) this.logger?.log?.(`[PublicFeedSummarizer] Summarized ${made} public-feed video(s)`);
    return made;
  }
}

module.exports = { PublicFeedSummarizer };
