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
 * Resume positions are bounded. Viewing records and saves are kept independently.
 */

const path = require("path");

const { withExclusiveLock, writeJsonAtomic, readJsonStore } = require("./json-file-lock");
const { createServiceError } = require("../utils/errors");

const STORE_VERSION = 2;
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
  return seconds >= duration - Math.min(FINISHED_TAIL_SECONDS, duration * 0.1) || seconds >= duration * FINISHED_FRACTION;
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
    return {
      positions: Object.assign(Object.create(null), stored?.positions),
      viewing: Object.assign(Object.create(null), stored?.viewing),
    };
  }

  _write(update) {
    return withExclusiveLock(this._file, this._lockState, () => {
      const data = this._read();
      const result = update(data);
      if (!writeJsonAtomic(this._file, { version: STORE_VERSION, ...data }, this._logger, "[YoutubePlayback]")) {
        throw createServiceError("Could not save viewing state", 500);
      }
      return result;
    }, { busyMessage: "Viewing state is being saved; retry." });
  }

  _position(data, videoId) {
    const entry = data.positions[videoId];
    const viewing = data.viewing[videoId];
    return {
      videoId,
      seconds: entry?.seconds || 0,
      duration: entry?.duration || viewing?.durationSeconds || 0,
      updatedAt: viewing?.playbackUpdatedAt || entry?.updatedAt || null,
    };
  }

  get(videoId) {
    if (!isVideoId(videoId)) throw createServiceError("Invalid video id", 400);
    return this._position(this._read(), videoId);
  }

  _view(data, videoId) {
    const position = this._position(data, videoId);
    const view = data.viewing[videoId] || {};
    const viewingStatus = view.viewingStatus || (position.seconds ? "in_progress" : "unwatched");
    return {
      videoId,
      saved: false,
      summaryRead: false,
      firstViewedAt: position.updatedAt,
      lastViewedAt: position.updatedAt,
      completedAt: null,
      updatedAt: position.updatedAt,
      ...view,
      viewingStatus,
      positionSeconds: position.seconds,
      durationSeconds: position.duration,
      completionPercent: viewingStatus === "completed" ? 100
        : position.duration ? Math.min(99, Math.floor(position.seconds / position.duration * 100)) : 0,
    };
  }

  list() {
    const data = this._read();
    return [...new Set([...Object.keys(data.positions), ...Object.keys(data.viewing)])]
      .map((id) => this._view(data, id));
  }

  importLegacy(ids) {
    if (!Array.isArray(ids) || ids.length > this._maxEntries || !ids.every(isVideoId)) {
      throw createServiceError("Invalid legacy viewing history", 400);
    }
    return this._write((data) => {
      for (const id of ids) data.viewing[id] = { ...data.viewing[id], legacyOpened: true };
      return ids.length;
    });
  }

  update(videoId, { action, video } = {}) {
    if (!isVideoId(videoId)) throw createServiceError("Invalid video id", 400);
    if (!["save", "unsave", "watched", "unwatched", "summary-read"].includes(action)) {
      throw createServiceError("Invalid viewing action", 400);
    }
    return this._write((data) => {
      const at = new Date().toISOString();
      const entry = data.viewing[videoId] ||= {};
      entry.updatedAt = at;
      this._remember(entry, video);
      if (action === "save" || action === "unsave") {
        entry.saved = action === "save";
        entry.savedAt = entry.saved ? at : null;
      }
      if (action === "summary-read") entry.summaryRead = true;
      if (action === "watched" || action === "unwatched") {
        const watched = action === "watched";
        entry.viewingStatus = watched ? "completed" : "unwatched";
        entry.completedAt = watched ? at : null;
        entry.playbackUpdatedAt = at;
        if (watched) {
          entry.firstViewedAt ||= data.positions[videoId]?.updatedAt || at;
          entry.lastViewedAt = at;
        }
        delete data.positions[videoId];
      }
      return this._view(data, videoId);
    });
  }

  _remember(entry, video) {
    for (const key of ["title", "channelLabel", "channelCategory", "channelHandle", "publishedAt"]) {
      if (typeof video?.[key] === "string" && video[key].trim()) entry[key] = video[key].trim().slice(0, 300);
    }
  }

  save(videoId, { seconds, duration, sampledAt, video } = {}) {
    if (!isVideoId(videoId)) throw createServiceError("Invalid video id", 400);
    const at = toSeconds(seconds, "seconds");
    const length = duration === undefined || duration === null ? 0 : toSeconds(duration, "duration");
    const ended = isFinished(at, length);
    const clear = at < MIN_RESUME_SECONDS || ended;
    const sample = sampledAt === undefined ? null : Date.parse(sampledAt);
    if (sample !== null && (!Number.isFinite(sample) || sample > Date.now() + 60000)) {
      throw createServiceError("Invalid playback timestamp", 400);
    }

    return this._write((data) => {
      const previous = this._position(data, videoId);
      if (sample !== null && sample <= Date.parse(previous.updatedAt)) return previous;
      const updatedAt = new Date(Math.min(sample ?? Date.now(), Date.now())).toISOString();
      const entry = data.viewing[videoId] ||= {};
      this._remember(entry, video);
      entry.firstViewedAt ||= previous.updatedAt || updatedAt;
      entry.lastViewedAt = updatedAt;
      entry.updatedAt = updatedAt;
      entry.playbackUpdatedAt = updatedAt;
      entry.durationSeconds = length;
      entry.viewingStatus = ended ? "completed" : "in_progress";
      entry.completedAt = ended ? updatedAt : null;
      delete data.positions[videoId];
      if (!clear) data.positions[videoId] = { seconds: at, duration: length, updatedAt };

      const ids = Object.keys(data.positions);
      for (const id of ids.slice(0, Math.max(0, ids.length - this._maxEntries))) delete data.positions[id];
      return { videoId, seconds: clear ? 0 : at, duration: length, updatedAt };
    });
  }
}

module.exports = { YoutubePlaybackStore, isVideoId, isFinished, MIN_RESUME_SECONDS };
