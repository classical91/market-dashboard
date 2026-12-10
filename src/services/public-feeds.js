"use strict";

// Read-only feeds that other sites (Archaeo, first) can show in a browser.
//
// The same rule as services/youtube-live-feed.js applies: this is a trust
// boundary, so each field that leaves is named here on purpose and nothing is
// forwarded wholesale. No per-channel failure reasons, no quota or provider
// state, no account notes and nothing about this server's own configuration.
//
// Only the YouTube categories and X templates on the allow-list are served
// (PUBLIC_FEED_YOUTUBE_CATEGORIES, PUBLIC_FEED_X_TEMPLATES). Anything else is a
// 404, so adding a theme to the dashboard never makes it public by accident.
//
// Video summaries travel only when already cached: Archaeo can read what the
// dashboard has generated, never ask Gemini for a new one (that spends credits
// and stays admin-gated on /api/youtube/summary).

const MAX_VIDEOS = 60;
const MAX_POSTS = 30;
const MAX_TEXT = 600;
const MAX_SUMMARY = 20000;

function isoOrNull(value) {
  if (!value) return null;
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

/** Only http(s) links travel; anything else becomes null. */
function httpUrl(value) {
  try {
    const url = new URL(String(value || ""));
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

function cleanText(value, max) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

/** Lower-cased ids, so "Category:Underworld" in the env still matches. */
function normalizeIds(list) {
  return new Set((Array.isArray(list) ? list : []).map((id) => String(id || "").trim().toLowerCase()).filter(Boolean));
}

/** A non-negative whole count, or null ("-1 watching" is never shown). */
function countOrNull(value) {
  if (value == null || value === "") return null;
  const count = Number(value);
  return Number.isFinite(count) && count >= 0 ? Math.floor(count) : null;
}

function narrowVideo(video, hasSummary) {
  const videoId = String(video?.id || "").trim();
  if (!/^[\w-]{6,20}$/.test(videoId)) return null;
  const state = ["live", "upcoming"].includes(video?.state) ? video.state : "video";
  const handle = String(video?.channelHandle || "").replace(/^@+/, "").trim();
  return {
    videoId,
    title: cleanText(video?.title || "Untitled", 200),
    channelName: cleanText(video?.channelLabel || video?.channelHandle || "", 80) || null,
    // Lets a page filter by channel and link to it; only a plain handle travels.
    channelHandle: /^[\w.-]{1,100}$/.test(handle) ? handle : null,
    thumbnail: httpUrl(video?.thumbnail) || `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`,
    publishedAt: isoOrNull(video?.publishedAt),
    state,
    // Live and scheduled details, as YouTube Intelligence shows them.
    scheduledStartTime: state === "video" ? null : isoOrNull(video?.scheduledStartTime),
    viewerCount: state === "live" ? countOrNull(video?.concurrentViewers) : null,
    // True when the dashboard already holds a summary for this video.
    hasSummary: state === "video" && typeof hasSummary === "function" ? Boolean(safeCall(hasSummary, videoId)) : false,
    watchUrl: `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`,
  };
}

function safeCall(fn, value) {
  try {
    return fn(value);
  } catch {
    return false;
  }
}

/**
 * A YouTube Intelligence payload for one category, narrowed for display.
 *
 * Live and upcoming streams come first so a busy upload week can never push
 * them past the limit; the rest are the newest uploads.
 */
function narrowVideoFeed(payload, category, { limit = MAX_VIDEOS, hasSummary } = {}) {
  const videos = Array.isArray(payload?.videos) ? payload.videos : [];
  const live = Array.isArray(payload?.live) ? payload.live : videos.filter((video) => video?.state === "live");
  const upcoming = Array.isArray(payload?.upcoming) ? payload.upcoming : videos.filter((video) => video?.state === "upcoming");
  const seen = new Set();
  const ordered = [...live, ...upcoming, ...videos]
    .map((video) => narrowVideo(video, hasSummary))
    .filter((video) => {
      if (!video || seen.has(video.videoId)) return false;
      seen.add(video.videoId);
      return true;
    })
    .slice(0, limit);
  const detection = payload?.meta?.liveDetection;
  return {
    kind: "youtube",
    id: category.id,
    name: cleanText(category.name || category.id, 60),
    videos: ordered,
    // "api": live state was checked. Anything else: an empty Live section
    // proves nothing, and the page should say so instead of "nothing is live".
    liveDetection: ["api", "degraded", "unavailable"].includes(detection) ? detection : "unavailable",
    generatedAt: isoOrNull(payload?.meta?.generatedAt) || new Date().toISOString(),
  };
}

/** A cached Gemini summary, narrowed to its text and when it was made. */
function narrowSummary(cached) {
  const text = typeof cached?.summary === "string" ? cached.summary.trim() : "";
  if (!text) return null;
  return {
    text: text.slice(0, MAX_SUMMARY),
    truncated: cached.truncated === true,
    generatedAt: isoOrNull(cached.generatedAt),
  };
}

function narrowPost(post) {
  const url = httpUrl(post?.url);
  if (!url || !/^https:\/\/(x|twitter)\.com\//.test(url)) return null;
  const handle = String(post?.handle || "").replace(/^@+/, "").trim();
  return {
    id: String(post?.id || "").slice(0, 40) || url,
    text: cleanText(post?.text, MAX_TEXT),
    image: httpUrl(post?.image),
    url,
    publishedAt: isoOrNull(post?.publishedAt),
    handle: /^\w{1,30}$/.test(handle) ? handle : null,
    name: cleanText(post?.label || handle, 80) || null,
  };
}

/** An X Intelligence template's posts (already merged and sorted), narrowed. */
function narrowPostFeed(template, posts, { limit = MAX_POSTS } = {}) {
  return {
    kind: "x",
    id: template.id,
    name: cleanText(template.name || template.id, 60),
    posts: (Array.isArray(posts) ? posts : []).map(narrowPost).filter(Boolean).slice(0, limit),
    generatedAt: new Date().toISOString(),
  };
}

module.exports = {
  narrowVideoFeed,
  narrowPostFeed,
  narrowSummary,
  normalizeIds,
  MAX_VIDEOS,
  MAX_POSTS,
};
