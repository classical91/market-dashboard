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

const MAX_VIDEOS = 24;
const MAX_POSTS = 30;
const MAX_TEXT = 600;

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

function narrowVideo(video) {
  const videoId = String(video?.id || "").trim();
  if (!/^[\w-]{6,20}$/.test(videoId)) return null;
  return {
    videoId,
    title: cleanText(video?.title || "Untitled", 200),
    channelName: cleanText(video?.channelLabel || video?.channelHandle || "", 80) || null,
    thumbnail: httpUrl(video?.thumbnail) || `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`,
    publishedAt: isoOrNull(video?.publishedAt),
    state: ["live", "upcoming"].includes(video?.state) ? video.state : "video",
    watchUrl: `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`,
  };
}

/** A YouTube Intelligence payload for one category, narrowed for display. */
function narrowVideoFeed(payload, category, { limit = MAX_VIDEOS } = {}) {
  const videos = Array.isArray(payload?.videos) ? payload.videos : [];
  return {
    kind: "youtube",
    id: category.id,
    name: cleanText(category.name || category.id, 60),
    videos: videos.map(narrowVideo).filter(Boolean).slice(0, limit),
    generatedAt: isoOrNull(payload?.meta?.generatedAt) || new Date().toISOString(),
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
  normalizeIds,
  MAX_VIDEOS,
  MAX_POSTS,
};
