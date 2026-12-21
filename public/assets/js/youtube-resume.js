/* Resume a YouTube video where it was left off, on any device.
 *
 * The page feeds this the YouTube embed's postMessage reports (infoDelivery
 * carries currentTime and duration once the page has said "listening"). It
 * saves the position to the server every few seconds of play, on pause, when
 * the video changes and when the tab is hidden; and keeps a local copy so a
 * device that is offline, or a server that is down, still resumes here.
 *
 *   var resume = YoutubeResume.create({ url: function (id) { return "/api/youtube/playback/" + id; } });
 *   resume.lookup(id).then(function (seconds) { player.src = embed(id, seconds); });
 *   resume.begin(id, start);  // a new video is playing (null for a live stream)
 *   resume.report(info);      // each infoDelivery / onStateChange
 *   resume.end();             // the player was closed
 *
 * The same logic is copied into Archaeo (js/resume.js); keep them in step.
 */
(function (root) {
  "use strict";

  var LOCAL_KEY = "yt:resume";
  var LOCAL_LIMIT = 300;
  var SAVE_EVERY_SECONDS = 10;
  var LOOKUP_TIMEOUT_MS = 2000;
  var MIN_RESUME_SECONDS = 5;
  var FINISHED_TAIL_SECONDS = 20;
  var FINISHED_FRACTION = 0.97;

  function finished(seconds, duration) {
    return duration > 0 && (seconds >= duration - Math.min(FINISHED_TAIL_SECONDS, duration * 0.1) || seconds >= duration * FINISHED_FRACTION);
  }

  function resumable(seconds, duration) {
    return seconds >= MIN_RESUME_SECONDS && !finished(seconds, duration);
  }

  function formatTime(total) {
    total = Math.floor(total);
    var h = Math.floor(total / 3600);
    var m = Math.floor((total % 3600) / 60);
    var s = total % 60;
    var pad = function (n) { return (n < 10 ? "0" : "") + n; };
    return h ? h + ":" + pad(m) + ":" + pad(s) : m + ":" + pad(s);
  }

  function create(options) {
    var url = options.url;
    var headers = options.headers || function () { return {}; };
    var enabled = options.enabled || function () { return true; };
    var storage = options.storage !== undefined ? options.storage : safeStorage();
    var fetchImpl = options.fetch || (root.fetch ? root.fetch.bind(root) : null);
    var current = null;

    function readLocal() {
      try {
        var parsed = JSON.parse((storage && storage.getItem(LOCAL_KEY)) || "{}");
        return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
      } catch (err) {
        return {};
      }
    }

    function writeLocal(id, seconds, duration, sampledAt) {
      if (!storage) return;
      var all = readLocal();
      delete all[id];
      if (resumable(seconds, duration)) all[id] = { s: seconds, d: duration, t: sampledAt };
      var ids = Object.keys(all);
      ids.slice(0, Math.max(0, ids.length - LOCAL_LIMIT)).forEach(function (old) { delete all[old]; });
      try { storage.setItem(LOCAL_KEY, JSON.stringify(all)); } catch (err) { /* best effort */ }
    }

    function sendServer(id, seconds, duration, sampledAt) {
      if (!fetchImpl || !enabled()) return;
      var h = Object.assign({ "Content-Type": "application/json" }, headers());
      var payload = { seconds: seconds, duration: duration };
      if (options.metadata) Object.assign(payload, options.metadata(id, sampledAt));
      try {
        // keepalive lets the save finish while the tab is closing.
        var sent = fetchImpl(url(id), {
          method: "POST",
          headers: h,
          body: JSON.stringify(payload),
          keepalive: true,
          credentials: options.credentials || "same-origin",
        });
        if (sent && sent.then) sent.then(function (response) {
          if (response.ok && options.onSaved) options.onSaved();
        }).catch(function () { /* the local copy still has it */ });
      } catch (err) { /* the local copy still has it */ }
    }

    function save() {
      // Nothing is saved until the video has actually played: the embed
      // reports 0:00 while it loads, which would wipe the saved position.
      if (!current || !current.started || !(current.seconds >= 0)) return;
      var seconds = Math.floor(current.seconds);
      if (seconds === current.saved) return;
      // A video resumed part-way can report 0:00 for a moment before it
      // jumps there; that is not the viewer rewinding to the start.
      if (current.from && seconds < MIN_RESUME_SECONDS && !current.ended) return;
      current.saved = seconds;
      writeLocal(current.id, seconds, Math.floor(current.duration || 0), current.sampledAt);
      sendServer(current.id, seconds, Math.floor(current.duration || 0), current.sampledAt);
    }

    /** Seconds to start `id` from: the newer of the server and local copies, or 0. */
    function lookup(id) {
      var local = readLocal()[id] || null;
      var localSeconds = local && resumable(local.s, local.d) ? local.s : 0;
      if (!fetchImpl || !enabled()) return Promise.resolve(localSeconds);

      var controller = root.AbortController ? new root.AbortController() : null;
      var timer = controller ? setTimeout(function () { controller.abort(); }, LOOKUP_TIMEOUT_MS) : null;
      return fetchImpl(url(id), {
        headers: Object.assign({ Accept: "application/json" }, headers()),
        credentials: options.credentials || "same-origin",
        signal: controller ? controller.signal : undefined,
      })
        .then(function (res) { return res.ok ? res.json() : null; })
        .then(function (data) {
          if (!data) return localSeconds;
          var serverAt = data.updatedAt ? new Date(data.updatedAt).getTime() : 0;
          // A newer local save (made offline, or not yet sent) wins.
          if (local && local.t > serverAt) return localSeconds;
          return resumable(data.seconds, data.duration) ? Math.floor(data.seconds) : 0;
        })
        .catch(function () { return localSeconds; })
        .then(function (seconds) {
          if (timer) clearTimeout(timer);
          return seconds;
        });
    }

    /** A new video started (at `start` seconds). Pass null for one that must not be tracked (a live stream). */
    function begin(id, start) {
      save();
      current = id ? { id: id, seconds: -1, duration: 0, saved: Math.floor(start || 0), from: Math.floor(start || 0), started: false, ended: false } : null;
    }

    function report(data) {
      if (!current || !data) return;
      var info = data.info;
      var state = null;
      if (data.event === "onStateChange") state = info;
      if (data.event === "infoDelivery" && info && typeof info === "object") {
        if (typeof info.duration === "number" && info.duration > 0) current.duration = info.duration;
        if (typeof info.currentTime === "number" && info.currentTime !== current.seconds) {
          current.seconds = info.currentTime;
          current.sampledAt = Date.now();
        }
        if (typeof info.playerState === "number") state = info.playerState;
      }
      if (state === 1) { current.started = true; current.ended = false; }
      if (state === 0 && current.duration) {
        current.started = current.ended = true;
        current.seconds = current.duration;
        current.sampledAt = Date.now();
      }
      if (state === 2 || state === 0) { save(); return; } // paused or ended
      if (current.seconds >= 0 && Math.abs(current.seconds - current.saved) >= SAVE_EVERY_SECONDS) save();
    }

    /** Where the tracked video is now (or was started from), in whole seconds; 0 if none. */
    function position() {
      if (!current) return 0;
      var at = current.started && current.seconds >= 0 ? current.seconds : current.saved;
      return resumable(at, current.duration) ? Math.floor(at) : 0;
    }

    function end() {
      save();
      current = null;
    }

    if (root.addEventListener) {
      root.addEventListener("pagehide", save);
      if (root.document) {
        root.document.addEventListener("visibilitychange", function () {
          if (root.document.visibilityState === "hidden") save();
        });
      }
    }

    return { lookup: lookup, begin: begin, report: report, end: end, save: save, position: position };
  }

  function safeStorage() {
    try { return root.localStorage; } catch (err) { return null; }
  }

  var api = { create: create, formatTime: formatTime, resumable: resumable };
  root.YoutubeResume = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
