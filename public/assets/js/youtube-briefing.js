(function (root) {
  "use strict";

  var DAY = 86400000;
  var VISIT_TIMEOUT = 30 * 60000;

  function recordVisit(previous, now) {
    var last = Number(previous?.last) || 0;
    var active = last && now - last < VISIT_TIMEOUT;
    return { since: (active ? Number(previous.since) : last) || now - DAY, last: now };
  }

  function build(items, viewing, previews, since, now) {
    var seen = new Set();
    var categories = new Map();
    var unwatched = 0;
    var unconsumed = 0;
    var ready = 0;
    var rows = items.filter(function (item) {
      var video = item.video;
      var time = Date.parse(video.publishedAt);
      if (!video.id || seen.has(video.id) || !(time >= since && time <= now)
        || video.state === "live" || video.state === "upcoming") return false;
      seen.add(video.id);
      var category = item.channelCategory || "Uncategorized";
      categories.set(category, (categories.get(category) || 0) + 1);
      var state = viewing?.get(video.id);
      if (!state?.viewingStatus || state.viewingStatus === "unwatched") unwatched++;
      if (state?.viewingStatus !== "completed" && !state?.summaryRead) unconsumed++;
      if (previews?.[video.id]) ready++;
      return true;
    }).sort(function (a, b) { return Date.parse(b.video.publishedAt) - Date.parse(a.video.publishedAt); });
    return { rows: rows, categories: Array.from(categories).sort(function (a, b) { return b[1] - a[1]; }),
      unwatched: viewing ? unwatched : null, unconsumed: viewing ? unconsumed : null, ready: ready };
  }

  var api = { build: build, recordVisit: recordVisit, DAY: DAY };
  root.YoutubeBriefing = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
