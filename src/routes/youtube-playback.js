"use strict";

const crypto = require("crypto");
const express = require("express");

const { createRateLimit } = require("../middleware/rate-limit");

/**
 * Where a YouTube video was left off, shared across devices.
 *
 * GET  /api/youtube/playback/:videoId   → { videoId, seconds, duration, updatedAt }
 * POST /api/youtube/playback/:videoId   { seconds, duration }
 *   YouTube Intelligence. Owner session or admin key, like the other personal
 *   stores (overview notes).
 *
 * GET  /api/public-playback/:videoId
 * POST /api/public-playback/:videoId
 *   The same store for Archaeo's Media page, which runs on another origin
 *   without the dashboard's session. Every request must carry the
 *   X-Playback-Key header matching YOUTUBE_PLAYBACK_SYNC_KEY; without that
 *   variable the routes answer 404 and Archaeo keeps positions per device.
 *   site-auth lets this prefix through; the key is checked here.
 */

function asyncRoute(handler) {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

function handlers(store, privateRoute = false) {
  return {
    read(req, res, next) {
      try {
        res.json(store.get(req.params.videoId));
      } catch (err) {
        next(err);
      }
    },
    write(req, res, next) {
      try {
        res.json(store.save(req.params.videoId, {
          seconds: req.body?.seconds,
          duration: req.body?.duration,
          sampledAt: req.body?.sampledAt,
          video: privateRoute ? req.body?.video : undefined,
        }));
      } catch (err) {
        next(err);
      }
    },
  };
}

function noStore(req, res, next) {
  res.setHeader("Cache-Control", "no-store");
  next();
}

function createYoutubePlaybackRouter({ store, requireAdmin }) {
  const router = express.Router();
  const { read, write } = handlers(store, true);
  router.use(noStore);
  router.get("/", requireAdmin, asyncRoute((req, res) => res.json({ videos: store.list() })));
  router.post("/import", requireAdmin, asyncRoute((req, res) => res.json({ imported: store.importLegacy(req.body?.ids) })));
  router.patch("/:videoId", requireAdmin, asyncRoute((req, res) => res.json(store.update(req.params.videoId, req.body))));
  router.get("/:videoId", requireAdmin, read);
  router.post("/:videoId", requireAdmin, write);
  return router;
}

function keyMatches(provided, expected) {
  const a = crypto.createHash("sha256").update(String(provided || "")).digest();
  const b = crypto.createHash("sha256").update(String(expected)).digest();
  return crypto.timingSafeEqual(a, b);
}

function normalizeOrigin(value) {
  try {
    const { origin } = new URL(String(value).trim());
    return origin === "null" ? "" : origin.toLowerCase();
  } catch {
    return "";
  }
}

function createPublicPlaybackRouter({ store, syncKey = "", allowedOrigins = [], rateLimitPerMinute = 120 }) {
  const router = express.Router();
  const key = String(syncKey || "").trim();
  const anyOrigin = allowedOrigins.includes("*");
  const origins = new Set(allowedOrigins.filter((origin) => origin !== "*").map(normalizeOrigin).filter(Boolean));
  const { read, write } = handlers(store);

  // CORS without credentials: the key travels in a header, never a cookie.
  router.use((req, res, next) => {
    const origin = req.get("Origin");
    if (anyOrigin) {
      res.set("Access-Control-Allow-Origin", "*");
    } else if (origin && origins.has(normalizeOrigin(origin))) {
      res.set("Access-Control-Allow-Origin", origin);
      res.vary("Origin");
    }
    res.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.set("Access-Control-Allow-Headers", "Content-Type, X-Playback-Key");
    res.set("X-Content-Type-Options", "nosniff");
    res.set("Cache-Control", "no-store");
    if (req.method === "OPTIONS") {
      res.set("Access-Control-Max-Age", "86400");
      return res.sendStatus(204);
    }
    return next();
  });

  router.use(createRateLimit({ limit: rateLimitPerMinute }));

  router.use((req, res, next) => {
    if (!key) return res.status(404).json({ error: "Playback sync is not enabled" });
    if (!keyMatches(req.get("X-Playback-Key"), key)) return res.status(401).json({ error: "Wrong playback sync key" });
    return next();
  });

  router.get("/:videoId", asyncRoute(read));
  router.post("/:videoId", asyncRoute(write));
  return router;
}

module.exports = { createYoutubePlaybackRouter, createPublicPlaybackRouter };
