"use strict";

const express = require("express");

const { resolveYoutubeChannels } = require("../config/youtube-channels");
const { narrowVideoFeed, narrowPostFeed, normalizeIds } = require("../services/public-feeds");

function asyncRoute(handler) {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

function byNewest(a, b) {
  const aTime = a.publishedAt ? new Date(a.publishedAt).getTime() : 0;
  const bTime = b.publishedAt ? new Date(b.publishedAt).getTime() : 0;
  return bTime - aTime;
}

/**
 * GET /api/public-feeds          → which feeds are public (id, name, kind)
 * GET /api/public-feeds/youtube/:categoryId
 * GET /api/public-feeds/x/:templateId
 *
 * Unauthenticated and cross-origin by design (site-auth exempts this prefix
 * for GET/HEAD/OPTIONS only), which is why every response is narrowed in
 * services/public-feeds.js and only allow-listed ids are served. The feeds
 * reuse the same service caches as the dashboard pages, so a visitor here
 * costs no more upstream quota than one on YouTube or X Intelligence.
 */
// "https://site.example/" and "https://site.example" name the same origin, and
// a browser always sends the bare form, so compare on the parsed origin.
function normalizeOrigin(value) {
  try {
    const { origin } = new URL(String(value).trim());
    return origin === "null" ? "" : origin.toLowerCase();
  } catch {
    return "";
  }
}

function createPublicFeedsRouter({
  youtubeService,
  channelRegistry,
  channelIdOverrides,
  xFeedService,
  accountRegistry,
  templateRegistry,
  youtubeCategories = [],
  xTemplates = [],
  allowedOrigins = [],
}) {
  const router = express.Router();
  const youtubeAllowed = normalizeIds(youtubeCategories);
  const xAllowed = normalizeIds(xTemplates);
  const anyOrigin = allowedOrigins.includes("*");
  const origins = new Set(
    allowedOrigins
      .filter((origin) => origin !== "*")
      .map(normalizeOrigin)
      .filter(Boolean),
  );

  // CORS for plain GETs. No credentials: these responses never depend on a
  // session, and a browser must not send the dashboard's cookie along.
  router.use((req, res, next) => {
    const origin = req.get("Origin");
    if (anyOrigin) {
      res.set("Access-Control-Allow-Origin", "*");
    } else if (origin && origins.has(normalizeOrigin(origin))) {
      res.set("Access-Control-Allow-Origin", origin);
      res.vary("Origin");
    }
    res.set("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
    res.set("X-Content-Type-Options", "nosniff");
    if (req.method === "OPTIONS") {
      res.set("Access-Control-Max-Age", "86400");
      return res.sendStatus(204);
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
      return res.status(405).json({ error: "Read-only" });
    }
    return next();
  });

  function publicCategories() {
    return channelRegistry.listCategories().filter((category) => youtubeAllowed.has(String(category.id).toLowerCase()));
  }

  function publicTemplates() {
    return templateRegistry.list().filter((template) => xAllowed.has(String(template.id).toLowerCase()));
  }

  router.get("/", (req, res) => {
    res.set("Cache-Control", "public, max-age=300");
    res.json({
      feeds: [
        ...publicCategories().map((category) => ({ kind: "youtube", id: category.id, name: category.name })),
        ...publicTemplates().map((template) => ({ kind: "x", id: template.id, name: template.name })),
      ],
    });
  });

  router.get(
    "/youtube/:categoryId",
    asyncRoute(async (req, res) => {
      const wanted = String(req.params.categoryId || "").trim().toLowerCase();
      const category = publicCategories().find((item) => String(item.id).toLowerCase() === wanted);
      if (!category) return res.status(404).json({ error: "Unknown or private feed" });

      const channels = channelRegistry.list().filter((channel) => channel.categoryId === category.id);
      const payload = await youtubeService.getIntelligence(resolveYoutubeChannels(channelIdOverrides, channels));
      res.set("Cache-Control", "public, max-age=300");
      return res.json(narrowVideoFeed(payload, category));
    }),
  );

  router.get(
    "/x/:templateId",
    asyncRoute(async (req, res) => {
      const wanted = String(req.params.templateId || "").trim().toLowerCase();
      const template = publicTemplates().find((item) => String(item.id).toLowerCase() === wanted);
      if (!template) return res.status(404).json({ error: "Unknown or private feed" });

      const accounts = templateRegistry.resolveAccounts(template.id, accountRegistry.list());
      const feeds = await xFeedService.getAccountFeeds(accounts.map((account) => account.handle));
      const posts = accounts
        .flatMap((account) => {
          const feed = feeds.get(account.handle);
          if (!feed || feed.error || !Array.isArray(feed.posts)) return [];
          return feed.posts.map((post) => ({ ...post, handle: account.handle, label: account.label }));
        })
        .sort(byNewest);
      res.set("Cache-Control", "public, max-age=300");
      return res.json(narrowPostFeed(template, posts));
    }),
  );

  return router;
}

module.exports = { createPublicFeedsRouter };
