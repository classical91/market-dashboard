"use strict";

/**
 * YoutubePlaybackStore
 *
 * Where each YouTube video was left off, so a video stopped on one device
 * resumes at the same point on another. YouTube Intelligence saves through
 * /api/youtube/playback (owner session); Archaeo's Media page saves through
 * /api/public-playback with the sync key. Both share this one file, so a
 * video paused in either resumes in both.
 *
 * File shape (DATA_DIR/youtube-playback.json):
 *   { "version": 1,
 *     "positions": { "<videoId>": { "seconds": 754, "duration": 3600, "updatedAt": "..." } } }
 *
 * Only the most recent MAX_ENTRIES videos are kept. A video watched to the end
 * is removed, so it starts from the beginning next time.
 */

const path = require("path");

const { withExclusiveLock, writeJsonAtomic, readJsonStore } = require("./json-file-lock");
const { createServiceError } = require("../utils/errors");

const STORE_VERSION = 1;
const MAX_ENTRIES = 1000;
// Twelve days of seconds: longer than any YouTube upload or stream archive.
const MAX_SECONDS = 12 * 24 * 60 * 60;
// Closer to the end than this counts as finished.
const FINISHED_TAIL_SECONDS = 20;
const FINISHED_FRACTION = 0.97;
// Less than this in, there is nothing worth resuming.
const MIN_RESUME_SECONDS = 5;

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

function isVideoId(value) {
  return typeof value === "string" && VIDEO_ID.test(value);
}

function toSeconds(value, field) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0 || number > MAX_SECONDS) {
    throw createServiceError(`${field} must be a number of seconds`, 400);
  }
  return Math.floor(number);
}

function isFinished(seconds, duration) {
  if (!duration) return false;
  return seconds >= duration - FINISHED_TAIL_SECONDS || seconds >= duration * FINISHED_FRACTION;
}

class YoutubePlaybackStore {
  constructor({ dataDir, logger = console, maxEntries = MAX_ENTRIES }) {
    this._file = path.join(dataDir, "youtube-playback.json");
    this._logger = logger;
    this._maxEntries = maxEntries;
    this._lockState = { depth: 0 };
  }

  _read() {
    const stored = readJsonStore(this._file, this._logger, "[YoutubePlayback]");
    const positions = stored && stored.positions && typeof stored.positions === "object" ? stored.positions : {};
    return positions;
  }

  /** { videoId, seconds, duration, updatedAt } — seconds 0 when there is nothing to resume. */
  get(videoId) {
    if (!isVideoId(videoId)) throw createServiceError("Invalid video id", 400);
    const entry = this._read()[videoId];
    if (!entry) return { videoId, seconds: 0, duration: 0, updatedAt: null };
    return { videoId, seconds: entry.seconds || 0, duration: entry.duration || 0, updatedAt: entry.updatedAt || null };
  }

  save(videoId, { seconds, duration } = {}) {
    if (!isVideoId(videoId)) throw createServiceError("Invalid video id", 400);
    const at = toSeconds(seconds, "seconds");
    const length = duration === undefined || duration === null ? 0 : toSeconds(duration, "duration");
    const clear = at < MIN_RESUME_SECONDS || isFinished(at, length);

    return withExclusiveLock(this._file, this._lockState, () => {
      const positions = this._read();
      const updatedAt = new Date().toISOString();
      delete positions[videoId];
      if (!clear) positions[videoId] = { seconds: at, duration: length, updatedAt };

      // Object keys keep insertion order, and the entry just saved went last,
      // so trimming from the front drops the videos untouched the longest.
      const ids = Object.keys(positions);
      for (const id of ids.slice(0, Math.max(0, ids.length - this._maxEntries))) delete positions[id];

      if (!writeJsonAtomic(this._file, { version: STORE_VERSION, positions }, this._logger, "[YoutubePlayback]")) {
        throw createServiceError("Could not save the playback position", 500);
      }
      return clear
        ? { videoId, seconds: 0, duration: length, updatedAt }
        : { videoId, seconds: at, duration: length, updatedAt };
    }, { busyMessage: "Playback position is being saved; retry." });
  }
}

module.exports = { YoutubePlaybackStore, isVideoId, isFinished, MIN_RESUME_SECONDS };
