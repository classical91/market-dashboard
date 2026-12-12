(function (root) {
  "use strict";

  var MAX_GAP = 48 * 3600000;
  var STOP = new Set(("about after again almost also among before breaking could details everything first from have " +
    "here into just latest more must news only over really says should some than that their them then these they this " +
    "today update very want watch what when where which while will with world would your").split(" "));

  function words(value) {
    return new Set((String(value || "").normalize("NFKD").toLowerCase().match(/[\p{L}\p{N}]+/gu) || [])
      .filter(function (term) { return (term.length >= 3 || /^\d+$/.test(term)) && !STOP.has(term); })
      .map(function (term) { return term.replace(/(ed|es|s)$/u, function (suffix) { return term.length >= 6 ? "" : suffix; }); }));
  }

  function overlap(a, b) {
    var hits = Array.from(a).filter(function (word) { return b.has(word); });
    return { count: hits.length, ratio: hits.length / Math.max(1, a.size + b.size - hits.length) };
  }

  function describe(item, previews) {
    var title = item.video.title || "";
    var entities = title.match(/\b(?:[A-Z]{2,}[A-Za-z\d-]*|[A-Z][a-z]+(?:\s+[A-Z][a-z]+)+)\b/g) || [];
    return {
      item: item, time: Date.parse(item.video.publishedAt),
      title: words(title), entities: words(entities.join(" ")),
      numbers: new Set(title.match(/\b\d+(?:\.\d+)?\b/g) || []),
      summary: words(previews?.[item.video.id]),
    };
  }

  function related(a, b) {
    if (a.item.channelCategory !== b.item.channelCategory || !a.item.channelCategory ||
      !(Math.abs(a.time - b.time) <= MAX_GAP)) return false;
    if (a.numbers.size && b.numbers.size && !overlap(a.numbers, b.numbers).count) return false;
    var title = overlap(a.title, b.title);
    if (title.count >= 4 && title.ratio >= 0.68) return true;
    var summary = overlap(a.summary, b.summary);
    return title.count >= 3 && title.ratio >= 0.45 &&
      overlap(a.entities, b.entities).count > 0 && summary.count >= 5 && summary.ratio >= 0.35;
  }

  function build(items, previews, viewing, history, sort) {
    var membership = history.membership || (history.membership = {});
    var read = history.read || (history.read = {});
    var isolated = history.isolated || (history.isolated = {});
    var groups = [];
    var candidates = new Map();
    items.forEach(function (item) {
      var id = item.video.id;
      var row = describe(item, previews);
      var options = (candidates.get(item.channelCategory) || []).filter(function (option) {
        return row.time >= option.rows[0].time - MAX_GAP;
      });
      var group = isolated[id] === true ? null : options.find(function (option) {
        return option.rows.every(function (other) { return isolated[other.item.video.id] !== true && related(row, other); });
      });
      candidates.set(item.channelCategory, options);
      if (group) group.rows.push(row);
      else {
        group = { rows: [row] };
        groups.push(group);
        if (isolated[id] !== true) candidates.set(item.channelCategory, options.concat(group));
      }
    });

    var allocated = new Set();
    var stories = groups.map(function (group) {
      var rows = group.rows;
      var members = rows.map(function (row) { return row.item; });
      var ids = members.map(function (item) { return item.video.id; });
      var known = ids.slice().reverse().map(function (id) { return Object.hasOwn(membership, id) ? membership[id] : null; }).filter(Boolean);
      var id = known.find(function (key) { return !allocated.has(key); }) || "story-" + ids.at(-1);
      if (allocated.has(id)) id = "separate-" + ids[0];
      allocated.add(id);
      ids.forEach(function (videoId) { membership[videoId] = id; });
      var latest = Math.max(...rows.map(function (row) { return row.time; }));
      return {
        id: id, members: members, latest: latest,
        first: Math.min(...rows.map(function (row) { return row.time; })),
        covered: new Set(members.map(function (item) { return item.channelHandle || item.channelLabel; })).size,
        read: Number(read[id] || 0) >= latest,
        unconsumed: members.filter(function (item) {
          var state = viewing?.get(item.video.id);
          return !state?.summaryRead && state?.viewingStatus !== "completed";
        }).length,
      };
    });
    return stories.sort(function (a, b) {
      if (sort === "covered") return b.covered - a.covered || b.latest - a.latest;
      if (sort === "unconsumed") return Number(a.read) - Number(b.read) || b.unconsumed - a.unconsumed || b.latest - a.latest;
      if (sort === "updated") return b.latest - a.latest;
      return b.first - a.first || b.latest - a.latest;
    });
  }

  var api = { build: build };
  root.YoutubeStories = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
