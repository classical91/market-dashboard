(function () {
  "use strict";

  var YT_ORIGIN = "https://www.youtube.com";

  // enablejsapi lets the page hear when a video ends so the queue can advance.
  function embedUrl(id, start) {
    var origin = window.location.origin && window.location.origin !== "null" ? "&origin=" + encodeURIComponent(window.location.origin) : "";
    return YT_ORIGIN + "/embed/" + encodeURIComponent(id) + "?autoplay=1&enablejsapi=1" + origin + (start ? "&start=" + start : "");
  }

  // Gemini can only summarize a finished video: a live stream is still being
  // recorded and an upcoming one has no content yet.
  function canSummarize(video) {
    return Boolean(video && video.id) && video.state !== "live" && video.state !== "upcoming";
  }
  function watchUrl(id) {
    return "https://youtu.be/" + encodeURIComponent(id);
  }
  function thumbUrl(id) {
    return "https://img.youtube.com/vi/" + encodeURIComponent(id) + "/hqdefault.jpg";
  }

  function formatRelativeDate(iso) {
    if (!iso) return "";
    var date = new Date(iso);
    if (isNaN(date.getTime())) return "";
    var diffMs = Date.now() - date.getTime();
    var day = 24 * 60 * 60 * 1000;
    var days = Math.floor(diffMs / day);
    if (days < 1) return "Today";
    if (days === 1) return "1 day ago";
    if (days < 30) return days + " days ago";
    var months = Math.floor(days / 30);
    if (months < 12) return months + (months === 1 ? " month ago" : " months ago");
    var years = Math.floor(months / 12);
    return years + (years === 1 ? " year ago" : " years ago");
  }

  // Scheduled streams read forwards, not backwards: "in 2 hours", not "2 hours ago".
  function formatCountdown(iso) {
    if (!iso) return "Start time TBA";
    var date = new Date(iso);
    if (isNaN(date.getTime())) return "Start time TBA";
    var diffMs = date.getTime() - Date.now();
    if (diffMs <= 0) return "Starting now";
    var minutes = Math.round(diffMs / 60000);
    if (minutes < 60) return "in " + minutes + (minutes === 1 ? " minute" : " minutes");
    var hours = Math.round(minutes / 60);
    if (hours < 24) return "in " + hours + (hours === 1 ? " hour" : " hours");
    var days = Math.round(hours / 24);
    return "in " + days + (days === 1 ? " day" : " days");
  }

  function formatViewers(count) {
    if (typeof count !== "number" || !isFinite(count)) return "";
    if (count < 1000) return count + " watching";
    return (count / 1000).toFixed(1).replace(/\.0$/, "") + "K watching";
  }

  // The API returns a flat `videos` list; older payloads only had per-channel
  // `channels[].videos`, so keep reading both.
  function normalizeUploads(data) {
    var uploads = data.videos || [];

    if (!uploads.length && data.channels) {
      uploads = [];
      data.channels.forEach(function (channel) {
        (channel.videos || []).forEach(function (video) {
          uploads.push(
            Object.assign({}, video, {
              channelHandle: video.channelHandle || channel.handle,
              channelLabel: video.channelLabel || channel.label,
              channelCategory: video.channelCategory || channel.category,
            })
          );
        });
      });

      uploads.sort(function (a, b) {
        var aTime = a.publishedAt ? new Date(a.publishedAt).getTime() : 0;
        var bTime = b.publishedAt ? new Date(b.publishedAt).getTime() : 0;
        return bTime - aTime;
      });
    }

    return uploads.map(toItem);
  }

  function toItem(video) {
    return {
      video: video,
      // The handle, not the label, is what a theme's membership is keyed by:
      // labels are display text and two channels may share one.
      channelHandle: normalizeHandle(video.channelHandle),
      channelLabel: video.channelLabel || video.channelHandle || "YouTube",
      channelCategory: video.channelCategory || "",
    };
  }

  function normalizeHandle(value) {
    return String(value == null ? "" : value).trim().replace(/^@+/, "").toLowerCase();
  }

  function videoDetail(video) {
    if (video.state === "live") return formatViewers(video.concurrentViewers) || "Streaming now";
    if (video.state === "upcoming") return formatCountdown(video.scheduledStartTime);
    return formatRelativeDate(video.publishedAt);
  }

  function queueLabel(queued, title) {
    return (queued ? "Remove from queue: " : "Add to queue: ") + title;
  }

  function syncQueueButton(button, queued) {
    button.setAttribute("aria-pressed", queued ? "true" : "false");
    button.setAttribute("aria-label", queueLabel(queued, button.dataset.title || "video"));
    button.title = queued ? "Remove from queue" : "Add to queue";
  }

  function buildCard(item, ctx) {
    var video = item.video;
    var wrap = document.createElement("div");
    wrap.className = "yt-card";
    var card = document.createElement("a");
    card.className = "yt-feed-card";
    card.href = video.url || watchUrl(video.id);
    card.target = "_blank";
    card.rel = "noopener";
    if (video.id) card.dataset.videoId = video.id;
    if (video.id === ctx.activeId) card.setAttribute("aria-current", "true");
    var state = ctx.viewing?.get(video.id);
    var watched = state?.viewingStatus === "completed";
    if (watched) wrap.classList.add("is-watched");

    var thumb = document.createElement("div");
    thumb.className = "yt-feed-thumb";

    var image = document.createElement("img");
    image.alt = "";
    image.loading = "lazy";
    image.decoding = "async";
    image.addEventListener("error", function () {
      image.remove();
      thumb.classList.add("is-missing");
    }, { once: true });
    image.src = video.thumbnail || thumbUrl(video.id);
    thumb.appendChild(image);

    var play = document.createElement("span");
    play.className = "yt-thumb-play";
    play.setAttribute("aria-hidden", "true");
    thumb.appendChild(play);

    if (video.state === "live" || video.state === "upcoming") {
      var badge = document.createElement("span");
      badge.className = "yt-badge yt-badge-" + video.state;
      badge.textContent = video.state === "live" ? "LIVE" : "UPCOMING";
      thumb.appendChild(badge);
    }

    if (watched) thumb.appendChild(watchedBadge("Watched"));
    else if (state?.completionPercent) thumb.appendChild(watchedBadge(state.completionPercent + "% viewed"));

    var body = document.createElement("div");
    body.className = "yt-feed-body";

    var monogram = document.createElement("span");
    monogram.className = "yt-channel-monogram";
    monogram.setAttribute("aria-hidden", "true");
    monogram.textContent = Array.from(item.channelLabel.trim().replace(/^@+/, ""))[0]?.toUpperCase() || "Y";
    body.appendChild(monogram);

    var copy = document.createElement("div");
    var title = document.createElement("div");
    title.className = "yt-feed-title";
    title.textContent = video.title;
    title.title = video.title;
    copy.appendChild(title);

    var meta = document.createElement("div");
    meta.className = "yt-feed-meta";

    var channel = document.createElement("span");
    channel.textContent = item.channelLabel;
    meta.appendChild(channel);

    var detail = videoDetail(video);
    if (detail) {
      var detailNode = document.createElement("span");
      detailNode.textContent = detail;
      meta.appendChild(detailNode);
    }

    copy.appendChild(meta);
    var preview = ctx.summaryPreviews && ctx.summaryPreviews[video.id];
    if (preview) {
      var previewText = document.createElement("p");
      previewText.className = "yt-summary-preview";
      previewText.textContent = "TL;DR · " + preview;
      copy.appendChild(previewText);
    }
    body.appendChild(copy);
    card.appendChild(thumb);
    card.appendChild(body);

    card.addEventListener("click", function (e) {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0 || !video.id) {
        return;
      }
      e.preventDefault();
      ctx.onSelect(item, card);
    });

    wrap.appendChild(card);

    // A sibling of the link, not a child: a button inside <a> is invalid and
    // would also trigger playback.
    if (video.id && ctx.queue) {
      var queueButton = document.createElement("button");
      queueButton.type = "button";
      queueButton.className = "yt-queue-toggle";
      queueButton.dataset.queueId = video.id;
      queueButton.dataset.title = video.title || "video";
      var icon = document.createElement("span");
      icon.className = "yt-queue-icon";
      icon.setAttribute("aria-hidden", "true");
      queueButton.appendChild(icon);
      syncQueueButton(queueButton, ctx.queue.has(video.id));
      queueButton.addEventListener("click", function () { ctx.onToggleQueue(item); });
      wrap.appendChild(queueButton);
    }

    // Gemini summary pill, top-left of the thumbnail (the queue toggle is top-right).
    if (ctx.onSummarize && canSummarize(video)) {
      var summary = document.createElement("button");
      summary.type = "button";
      summary.className = "yt-summary-chip";
      summary.textContent = "Summary";
      summary.setAttribute("aria-label", "Summarize " + (video.title || "video") + " with Gemini");
      summary.addEventListener("click", function () { ctx.onSummarize(item); });
      wrap.appendChild(summary);
    }

    if (ctx.viewing && canSummarize(video)) {
      var actions = document.createElement("div");
      actions.className = "yt-viewing-actions";
      // Short visible text beside an icon; the full wording is the button's name.
      function addAction(action, label, text, icon, on) {
        var button = document.createElement("button");
        button.type = "button";
        button.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + icon + '"/></svg>';
        button.append(text);
        button.setAttribute("aria-label", label);
        button.title = label;
        button.classList.toggle("is-on", !!on);
        button.addEventListener("click", function () { ctx.onViewingAction(item, action); });
        actions.appendChild(button);
      }
      addAction(state?.saved ? "unsave" : "save", state?.saved ? "Remove saved" : "Save for later",
        state?.saved ? "Saved" : "Save", "M6 3h12v18l-6-4.5L6 21z", state?.saved);
      addAction(watched ? "unwatched" : "watched", watched ? "Mark unwatched" : "Mark watched", watched ? "Watched" : "Mark watched", "M4 12.5l5 5L20 6.5", watched);
      if (state?.lastViewedAt) {
        var viewed = document.createElement("time");
        viewed.dateTime = state.lastViewedAt;
        viewed.textContent = "Viewed " + new Date(state.lastViewedAt).toLocaleDateString();
        actions.appendChild(viewed);
      } else if (state?.legacyOpened) {
        var opened = document.createElement("span");
        opened.textContent = "Previously opened";
        actions.appendChild(opened);
      }
      if (state?.summaryRead) {
        var read = document.createElement("span");
        read.textContent = "Summary read";
        actions.appendChild(read);
      }
      wrap.appendChild(actions);
    }
    return wrap;
  }

  function watchedBadge(text) {
    var node = document.createElement("span");
    node.className = "yt-watched-badge";
    node.textContent = text;
    return node;
  }

  function setMessage(root, message) {
    var empty = document.createElement("div");
    empty.className = "yt-empty";
    empty.setAttribute("role", "status");
    empty.textContent = message;
    root.replaceChildren(empty);
  }

  function renderGrid(root, items, emptyText, ctx, searchTerms) {
    var matches = items.filter(function (item) {
      var text = [item.video.title, item.channelLabel, item.channelHandle].join(" ").toLowerCase();
      return searchTerms.every(function (term) { return text.includes(term); });
    });
    if (!matches.length) {
      setMessage(root, items.length ? "No matches for your search." : emptyText);
      return 0;
    }

    var grid = document.createElement("div");
    grid.className = "yt-channel-videos";
    matches.forEach(function (item) {
      grid.appendChild(buildCard(item, ctx));
    });
    root.replaceChildren(grid);
    return matches.length;
  }

  // Failure reasons from the API. The server logs the full cause; the page
  // only ever renders these fixed strings, so nothing sensitive can leak here.
  var REASON_HINTS = {
    "missing-api-key": "YouTube Data API key not configured on the server",
    "quota-exceeded": "YouTube API daily quota exhausted",
    "api-rejected": "YouTube API rejected the request",
    "rss-failed": "YouTube feed did not respond",
    "channel-id-unresolved": "channel ID could not be resolved",
  };

  function renderFailures(root, failed) {
    if (!root || !failed.length) return;

    var err = document.createElement("div");
    err.className = "yt-channel-error";

    var byReason = {};
    failed.forEach(function (channel) {
      var reason = channel.reason || "rss-failed";
      if (!byReason[reason]) byReason[reason] = [];
      byReason[reason].push(channel.label);
    });

    err.textContent = Object.keys(byReason)
      .map(function (reason) {
        return (
          byReason[reason].join(", ") +
          " unavailable — " +
          (REASON_HINTS[reason] || "feed request failed")
        );
      })
      .join(" · ");

    root.appendChild(err);
  }

  function showStreams(live, upcoming) {
    var shown = { "yt-live": live, "yt-upcoming": upcoming };
    Object.keys(shown).forEach(function (id) {
      document.getElementById(id).hidden = !shown[id];
      document.querySelector('#ytJumpLinks a[href="#' + id + '"]').hidden = !shown[id];
    });
    document.getElementById("ytStreams").hidden = !live && !upcoming;
  }

  function emptyLiveText(meta) {
    if (meta && meta.liveDetection === "unavailable") {
      return "Live detection needs a YouTube Data API key on the server.";
    }
    if (meta && meta.liveDetection === "degraded") {
      return "Live status is temporarily unavailable — showing uploads only.";
    }
    return "No channels are live right now.";
  }

  var CATEGORY_KEY = "yt:category";

  function readStoredCategory() {
    try {
      return window.localStorage.getItem(CATEGORY_KEY) || "";
    } catch (e) {
      // Private mode and blocked site data both throw here. A remembered category
      // is a convenience; losing it must not stop the page rendering.
      return "";
    }
  }

  // The sidebar opens the page on the markets view: ?category=crypto-stocks.
  // A feed shows one view, so prefer a mix or category named for both crypto
  // and stocks (e.g. a "Crypto & Stocks" mix), then Crypto, then Stocks.
  var MARKETS_VIEW = "crypto-stocks";

  function resolveLinkedView(linked, categories, mixes) {
    if (linked !== MARKETS_VIEW) return linked;
    var views = mixes.concat(categories);
    function named(test) {
      var match = views.find(function (view) { return test(String(view.name || "").toLowerCase()); });
      return match ? match.id : "";
    }
    return named(function (name) { return /crypto/.test(name) && /stock/.test(name); })
      || named(function (name) { return name === "crypto"; })
      || named(function (name) { return name === "stocks" || name === "stock"; })
      || named(function (name) { return /crypto/.test(name); })
      || "all";
  }

  function storeCategory(id) {
    try {
      window.localStorage.setItem(CATEGORY_KEY, id);
    } catch (e) {
      /* best effort */
    }
  }

  function filterUploads(items, days, sort, now) {
    var cutoff = now - Number(days) * 86400000;
    return items.map(function (item) {
      return { item: item, time: Date.parse(item.video.publishedAt) };
    }).filter(function (entry) {
      return days === "all" || (entry.time >= cutoff && entry.time <= now);
    }).sort(function (a, b) {
      if (!Number.isFinite(a.time)) return Number.isFinite(b.time) ? 1 : 0;
      if (!Number.isFinite(b.time)) return -1;
      return sort === "oldest" ? a.time - b.time : b.time - a.time;
    }).map(function (entry) { return entry.item; });
  }

  function render(roots, data, ctx, query) {
    var meta = data.meta || {};
    var failed = data.failedFeeds || [];
    var items = normalizeUploads(data);

    function wrap(list) {
      return list.map(toItem);
    }

    var live = data.live
      ? wrap(data.live)
      : items.filter(function (item) {
          return item.video.state === "live";
        });
    var upcoming = data.upcoming
      ? wrap(data.upcoming)
      : items.filter(function (item) {
          return item.video.state === "upcoming";
        });

    // Streams already have their own sections above; the uploads feed shows
    // everything else so nothing is listed twice.
    var uploads = items.filter(function (item) {
      return item.video.state !== "live" && item.video.state !== "upcoming";
    });

    uploads = filterUploads(uploads, ctx.days, ctx.sort, Date.now());
    if (ctx.viewing && ctx.viewingFilter !== "all") {
      uploads = uploads.filter(function (item) {
        var state = ctx.viewing.get(item.video.id);
        return ctx.viewingFilter === "saved" ? state?.saved
          : (state?.viewingStatus || "unwatched") === ctx.viewingFilter;
      });
    }
    var searchTerms = query.toLowerCase().split(/\s+/).map(function (term) {
      return term.replace(/^@+/, "");
    }).filter(Boolean);
    var liveCount = renderGrid(roots.live, live, emptyLiveText(meta), ctx, searchTerms);
    var upcomingCount = renderGrid(roots.upcoming, upcoming, "", ctx, searchTerms);
    // Empty stream sections stay out of the way of the videos. The exception:
    // when live detection is down, say so rather than imply nobody is live.
    var liveUnknown = meta.liveDetection === "unavailable" || meta.liveDetection === "degraded";
    showStreams(liveCount > 0 || (liveUnknown && !searchTerms.length), upcomingCount > 0);
    var count = liveCount + upcomingCount;
    count += renderGrid(roots.uploads, uploads, ctx.days === "all" ? "No videos found yet." : "No loaded uploads in this time range.", ctx, searchTerms);
    renderFailures(roots.uploads, failed);
    return count;
  }

  // Each category has its own page at /youtube/<key>. The key is the category
  // ID without its "category:" prefix: IDs are unique and survive a rename,
  // where a slug built from the name would not. /youtube/<key>.html works too.
  var CATEGORY_PAGE_PATTERN = /^\/youtube\/([^/]+)\/?$/;

  function categoryPageKey(category) {
    return String(category.id || "").replace(/^category:/, "");
  }

  function categoryPageHref(category) {
    return "/youtube/" + encodeURIComponent(categoryPageKey(category));
  }

  // The category this page is locked to, read from its path, or "" on the
  // main page (/youtube-v2.html or /youtube).
  function pageCategoryKey() {
    var match = window.location.pathname.match(CATEGORY_PAGE_PATTERN);
    if (!match) return "";
    var key = match[1];
    try {
      key = decodeURIComponent(key);
    } catch (e) { /* malformed escape: use it as typed */ }
    return key.toLowerCase().replace(/\.html$/, "");
  }

  function findPageCategory(categories, key) {
    return categories.find(function (category) {
      return categoryPageKey(category).toLowerCase() === key
        || String(category.slug || "").toLowerCase() === key;
    }) || null;
  }

  function renderCategoryPages(nav, categories, activeId, mixes) {
    if (!nav) return;
    nav.replaceChildren();
    // ?category=all: without it the main page reopens its remembered view.
    var views = [{ id: "all", name: "All", href: "/youtube-v2.html?category=all" }].concat(categories.map(function (category) {
      return { id: category.id, name: category.name, count: category.channelCount, href: categoryPageHref(category) };
    }), (mixes || []).map(function (mix) {
      return { id: mix.id, name: mix.name, count: mix.channelCount, href: "/youtube-v2.html?category=" + encodeURIComponent(mix.id) };
    }));
    views.forEach(function (view) {
      var link = document.createElement("a");
      link.href = view.href;
      link.dataset.viewId = view.id;
      link.textContent = view.name;
      if (view.count != null) {
        var count = document.createElement("span");
        count.className = "yt-category-page-count";
        count.textContent = String(Number(view.count || 0));
        link.appendChild(count);
      }
      if (view.id === activeId) link.setAttribute("aria-current", "page");
      nav.appendChild(link);
    });
    nav.hidden = views.length === 1;
  }

  // Categories and saved mixes share one picker: a mix is just another view of
  // the feed, and its "mix:" ID travels through the same parameter.
  function setupCategoryFilter(select, categories, activeId, onChange, mixes) {
    var all = {
      id: "all",
      name: "All Categories",
      channelCount: categories.reduce(function (sum, category) {
        return sum + Number(category.channelCount || 0);
      }, 0),
    };
    function option(view) {
      var node = document.createElement("option");
      node.value = view.id;
      node.textContent = view.name + " (" + Number(view.channelCount || 0) + ")";
      return node;
    }
    select.replaceChildren();
    if (!mixes || !mixes.length) {
      [all].concat(categories).forEach(function (category) { select.appendChild(option(category)); });
    } else {
      select.appendChild(option(all));
      var categoryGroup = document.createElement("optgroup");
      categoryGroup.label = "Categories";
      categories.forEach(function (category) { categoryGroup.appendChild(option(category)); });
      var mixGroup = document.createElement("optgroup");
      mixGroup.label = "Mixes";
      mixes.forEach(function (mix) { mixGroup.appendChild(option(mix)); });
      if (categories.length) select.appendChild(categoryGroup);
      select.appendChild(mixGroup);
    }
    select.value = activeId;
    select.onchange = function () { onChange(select.value); };
  }

  // A category deleted in another tab leaves this page holding an ID the server
  // no longer knows, which it answers with a 400. That is recoverable: fall
  // back to All Categories rather than blanking the page.
  function safeStorage() {
    try {
      return window.localStorage;
    } catch (e) {
      return null;
    }
  }

  function staleCategoryError(status, categoryId) {
    return status === 400 && categoryId && categoryId !== "all";
  }

  function init() {
    var player = document.getElementById("ytPlayer");
    if (!player) return;

    var watch = document.getElementById("ytWatch");
    var watchTitle = document.getElementById("ytWatchTitle");
    var watchChannel = document.getElementById("ytWatchChannel");
    var watchDetail = document.getElementById("ytWatchDetail");
    var playerLink = document.getElementById("ytPlayerLink");
    var castLink = document.getElementById("ytCastLink");
    var castUrl = new URL(YT_ORIGIN + "/watch");
    var copyLinkButton = document.getElementById("ytCopyLink");
    var copyLinkLabel = copyLinkButton ? copyLinkButton.innerHTML : "";
    var copyLinkTimer = null;
    var search = document.getElementById("ytSearch");
    var publishedWithin = document.getElementById("ytPublishedWithin");
    var viewingFilter = document.getElementById("ytViewingStatus");
    var uploadSort = document.getElementById("ytUploadSort");
    [publishedWithin, uploadSort, viewingFilter].forEach(function (control) {
      var key = "yt:filter:" + control.id;
      try {
        var stored = safeStorage()?.getItem(key);
        if (Array.from(control.options).some(function (option) { return option.value === stored; })) control.value = stored;
      } catch (error) { /* best effort */ }
      control.addEventListener("change", function () {
        try { safeStorage()?.setItem(key, control.value); } catch (error) { /* best effort */ }
        renderFeed();
      });
    });
    var select = document.getElementById("ytCategoryFilter");
    var refresh = document.getElementById("ytRefresh");
    var status = document.getElementById("ytFeedStatus");
    var loginLink = document.getElementById("ytLoginLink");
    var categoryPages = document.getElementById("ytCategoryPages");
    var pageTitle = document.getElementById("ytPageTitle");
    var backLink = document.getElementById("ytBackLink");
    var pageKey = pageCategoryKey();
    if (loginLink && pageKey) {
      loginLink.href = "/login?returnTo=" + encodeURIComponent(window.location.pathname);
    }
    var roots = {
      live: document.getElementById("ytLiveFeeds"),
      upcoming: document.getElementById("ytUpcomingFeeds"),
      uploads: document.getElementById("ytChannelFeeds"),
    };
    var stage = document.getElementById("ytStage");
    var queueSection = document.getElementById("ytQueue");
    var queueList = document.getElementById("ytQueueList");
    var queueCount = document.getElementById("ytQueueCount");
    var queuePlay = document.getElementById("ytQueuePlay");
    var queueClear = document.getElementById("ytQueueClear");
    var queueAutoplay = document.getElementById("ytQueueAutoplay");
    var queueCollapse = document.getElementById("ytQueueCollapse");
    var menuToggle = document.getElementById("ytMenuToggle");
    var queueAnnounce = document.getElementById("ytQueueAnnounce");
    var playNextButton = document.getElementById("ytPlayNext");
    var summarizeButton = document.getElementById("ytSummarize");
    var summarizeItem = null;
    var playingItem = null;
    var queue = window.YoutubeQueue && queueSection
      ? window.YoutubeQueue.createQueue({ storage: safeStorage() })
      : null;
    var viewing = null;
    var viewingRequest = 0;
    var videoMetadata = new Map();

    function viewingHeaders() {
      var key = window.AdminKey?.get?.();
      return key ? { "x-admin-key": key } : {};
    }

    async function viewRequest(path, method, body) {
      var result = await fetch("/api/youtube/playback" + path, {
        method: method,
        headers: Object.assign({ Accept: "application/json", "Content-Type": "application/json" }, viewingHeaders()),
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!result.ok) throw new Error("Could not sync viewing state.");
      return result.json();
    }

    function rememberItem(item) {
      var video = item.video;
      var metadata = { title: video.title, channelLabel: item.channelLabel, channelCategory: item.channelCategory,
        channelHandle: item.channelHandle, publishedAt: video.publishedAt };
      videoMetadata.set(video.id, metadata);
      return metadata;
    }

    async function loadViewing(importLegacy) {
      var token = ++viewingRequest;
      try {
        if (importLegacy) {
          var legacy = JSON.parse(safeStorage()?.getItem("yt:watched") || "[]");
          if (Array.isArray(legacy) && !safeStorage()?.getItem("yt:legacy-viewing-import")) {
            var ids = legacy.filter(function (id) { return typeof id === "string" && /^[A-Za-z0-9_-]{11}$/.test(id); }).slice(-1000);
            if (ids.length) await viewRequest("/import", "POST", { ids: ids });
            safeStorage()?.setItem("yt:legacy-viewing-import", "1");
          }
        }
        var data = await viewRequest("", "GET");
        if (token !== viewingRequest || !Array.isArray(data.videos)) return;
        viewing = new Map(data.videos.map(function (entry) { return [entry.videoId, entry]; }));
        document.getElementById("ytViewingFilter").hidden = false;
        if (!playingId) renderFeed();
      } catch (error) { /* playback can still resume from this device */ }
    }

    async function updateViewing(item, action) {
      try {
        await viewRequest("/" + encodeURIComponent(item.video.id), "PATCH", { action: action, video: rememberItem(item) });
        await loadViewing(false);
      } catch (error) {
        announce(error.message);
        setStatus(error.message);
        throw error;
      }
    }
    var payload;
    var request;
    var playingId = null;
    var feedNote = "";
    var pendingFocus = null;
    var dragId = null;
    var listenTimer = null;
    var heardPlayer = false;
    // Where each video was left off, saved on the server so another device
    // resumes it (youtube-resume.js). playToken drops a slow lookup that a
    // newer play or a timestamp seek has overtaken.
    var resume = window.YoutubeResume ? window.YoutubeResume.create({
      url: function (id) { return "/api/youtube/playback/" + encodeURIComponent(id); },
      headers: viewingHeaders,
      metadata: function (id, sampledAt) { return { sampledAt: new Date(sampledAt).toISOString(), video: videoMetadata.get(id) }; },
      onSaved: function () { if (!playingId) loadViewing(false); },
    }) : null;
    var playToken = 0;
    var endedFor = null;

    castLink.addEventListener("click", function () {
      var seconds = resume ? resume.position() : 0;
      if (seconds) castUrl.searchParams.set("t", seconds);
      else castUrl.searchParams.delete("t");
      castLink.href = castUrl.href;
    });

    // Routine notes ("Feed checked at…") live in the More menu so the videos
    // start higher; the row above the feed is for searches and problems. Routine
    // text stays in the row's live region for screen readers.
    function setStatus(text, routine) {
      status.textContent = text;
      document.getElementById("ytFeedNote").textContent = text;
      document.getElementById("ytFeedStatusRow").classList.toggle("is-routine", !!routine);
    }

    /* ---- Menu bar ---- */

    var menubar = document.getElementById("ytMenubar");
    var menus = Array.from(menubar.querySelectorAll(".yt-menu"));

    function closeMenus(except) {
      menus.forEach(function (menu) { if (menu !== except) menu.open = false; });
    }

    function syncMenuLabels() {
      var name = select.value && select.value !== "all" ? select.selectedOptions[0].textContent.replace(/ \(\d+\)$/, "") : "Categories";
      document.getElementById("ytCategoryLabel").textContent = name;
      categoryPages.querySelectorAll("a").forEach(function (link) {
        if (link.dataset.viewId === select.value) link.setAttribute("aria-current", pageKey ? "page" : "true");
        else link.removeAttribute("aria-current");
      });
      var active = [publishedWithin.value !== "all", viewing && viewingFilter.value !== "all", uploadSort.value !== "newest"].filter(Boolean).length;
      var badge = document.getElementById("ytFilterCount");
      badge.textContent = active;
      badge.setAttribute("aria-label", active + " active");
      badge.hidden = !active;
    }

    menus.forEach(function (menu) {
      menu.addEventListener("toggle", function () { if (menu.open) closeMenus(menu); });
    });
    menubar.addEventListener("click", function (event) {
      if (event.target.closest(".yt-menu-panel :is(a, button)")) closeMenus();
    });
    document.addEventListener("click", function (event) {
      if (!menubar.contains(event.target)) closeMenus();
    });
    // Tapping into the player's iframe never reaches the document.
    window.addEventListener("blur", function () {
      if (document.activeElement === player) closeMenus();
    });
    // Capture: an open menu takes Escape before the player does.
    document.addEventListener("keydown", function (event) {
      var open = event.key === "Escape" && menus.find(function (menu) { return menu.open; });
      if (!open || document.querySelector('.manage-overlay, [role="dialog"][aria-modal="true"]')) return;
      event.preventDefault();
      open.open = false;
      open.querySelector("summary").focus();
    }, true);

    /* ---- Library: one list at a time, opened from the menu ---- */

    var libraryView = "";
    var libraryButtons = Array.from(document.querySelectorAll("[data-library]"));

    function openLibrary(id) {
      libraryView = id;
      document.getElementById("ytLibrary").hidden = !id;
      libraryButtons.forEach(function (button) {
        var current = button.dataset.library === id;
        document.getElementById(button.dataset.library).hidden = !current;
        button.toggleAttribute("aria-current", current);
        if (current) document.getElementById("ytLibraryHeading").textContent = button.textContent;
      });
      if (!id) return;
      renderFeed();
      document.getElementById("ytLibrary").scrollIntoView({ block: "start" });
      document.getElementById("ytLibraryHeading").focus({ preventScroll: true });
    }

    libraryButtons.forEach(function (button) {
      button.addEventListener("click", function () { openLibrary(button.dataset.library); });
    });
    document.getElementById("ytLibraryClose").addEventListener("click", function () { openLibrary(""); });
    ["ytAllVideos", "ytCatchUpLink"].forEach(function (id) {
      document.getElementById(id).addEventListener("click", function () { openLibrary(""); });
    });

    function renderFeed() {
      syncMenuLabels();
      var ctx = { onSelect: onSelect, activeId: playingId, queue: queue, onToggleQueue: toggleQueue, onSummarize: summarizeItem, viewing: viewing, viewingFilter: viewingFilter.value, onViewingAction: function (item, action) { updateViewing(item, action).catch(function () {}); }, summaryPreviews: payload?.summaryPreviews, days: publishedWithin.value, sort: uploadSort.value };
      renderLibrary(ctx);
      renderBriefing();
      if (!payload) return;
      var count = render(roots, payload, ctx, search.value);
      var searching = !!search.value.trim();
      setStatus((searching ? count + (count === 1 ? " matching video. " : " matching videos. ") : "") + feedNote + " Uploads are limited to the recent videos available from each source.",
        !searching && !feedIssue(payload));
    }

    var briefingPanel = document.getElementById("catch-me-up");
    var briefingPeriod = document.getElementById("ytBriefingPeriod");
    var briefingRead = document.getElementById("ytBriefingRead");
    var visit = null;
    var storyRank = document.getElementById("ytStoryRank");
    var storyHistory = readPreference("yt:stories") || {};
    var openStories = new Set();
    var storyLimit = 24;

    function readPreference(key) {
      try { return JSON.parse(safeStorage()?.getItem(key) || "null"); } catch (error) { return null; }
    }

    function writePreference(key, value) {
      try { safeStorage()?.setItem(key, JSON.stringify(value)); } catch (error) { /* best effort */ }
    }

    function showView() {
      var catchUp = window.location.hash === "#catch-me-up";
      briefingPanel.hidden = !catchUp;
      document.getElementById("yt-rss").hidden = catchUp;
      document.body.classList.toggle("yt-catch-up", catchUp);
      document.getElementById("ytCatchUpLink").toggleAttribute("aria-current", catchUp);
      document.getElementById("ytAllVideos").toggleAttribute("aria-current", !catchUp);
      renderBriefing();
      if (catchUp && window.location.hash === "#" + briefingPanel.id) briefingPanel.scrollIntoView({ block: "start" });
    }

    function briefingElement(tag, label) {
      var node = document.createElement(tag);
      if (label != null) node.textContent = label;
      return node;
    }

    function renderBriefing() {
      if (briefingPanel.hidden || !payload || !visit) return;
      var now = Date.now();
      var period = briefingPeriod.value;
      var since = period === "visit" ? visit.since : now - window.YoutubeBriefing.DAY * (period === "day" ? 1 : 7);
      var briefing = window.YoutubeBriefing.build(normalizeUploads(payload), viewing, payload.summaryPreviews, since, now);
      document.getElementById("ytBriefingWindow").textContent =
        (payload.selectedCategory?.name || "All Categories") + " · From " + new Date(since).toLocaleString() +
        " · Counts cover the available uploads.";
      var stories = window.YoutubeStories.build(briefing.rows, payload.summaryPreviews, viewing, storyHistory, storyRank.value);
      writePreference("yt:stories", storyHistory);
      var counts = document.getElementById("ytBriefingCounts");
      var metrics = [
        ["New uploads", briefing.rows.length],
        ["Unwatched", briefing.unwatched ?? "—"],
        ["Unconsumed uploads", briefing.unconsumed ?? "—"],
        ["Unread stories", stories.filter(function (story) { return !story.read; }).length],
        ["Live streams", payload.live?.length || 0],
        ["Cached summaries", briefing.ready],
      ];
      counts.replaceChildren();
      metrics.forEach(function (row) {
        var metric = briefingElement("div");
        metric.append(briefingElement("dt", row[0]), briefingElement("dd", row[1]));
        counts.appendChild(metric);
      });
      document.getElementById("ytBriefingCategories").replaceChildren(...briefing.categories.map(function (row) {
        return briefingElement("li", row[0] + " · " + row[1]);
      }));
      var root = document.getElementById("ytBriefingVideos");
      root.replaceChildren();
      if (!briefing.rows.length) setMessage(root, "No loaded uploads in this briefing window.");
      stories.slice(0, storyLimit).forEach(function (story) {
        var details = briefingElement("details");
        details.className = "yt-briefing-item";
        var title = story.members[0].video.title;
        var sources = story.covered + (story.covered === 1 ? " channel" : " channels");
        var header = briefingElement("summary", title + " · " + sources + (story.read ? " · Read" : ""));
        details.append(header);
        details.open = story.members.length === 1 || openStories.has(story.id);
        details.ontoggle = function () {
          if (details.open) openStories.add(story.id);
          else openStories.delete(story.id);
        };

        if (story.members.length > 1) renderCoverageBrief(details, story);
        story.members.forEach(function (item) {
          details.append(renderSource(item, story));
        });
        var readStory = briefingElement("button", story.read ? "Story read" : "Mark story read");
        readStory.type = "button";
        readStory.className = "yt-refresh";
        readStory.disabled = story.read;
        readStory.onclick = function () {
          storyHistory.read[story.id] = story.latest;
          renderBriefing();
        };
        details.append(readStory);
        root.append(details);
      });
      if (stories.length > storyLimit) {
        var more = briefingElement("button", "Show more stories");
        more.type = "button";
        more.className = "yt-refresh";
        more.onclick = function () { storyLimit += 24; renderBriefing(); };
        root.append(more);
      }
      var readKey = "yt:briefing-read:" + select.value + ":" + period;
      var newest = briefing.rows[0]?.video.publishedAt;
      var read = newest && Date.parse(readPreference(readKey)) >= Date.parse(newest);
      briefingRead.disabled = !newest || Boolean(read);
      briefingRead.textContent = read ? "Briefing read" : "Mark briefing read";
      briefingRead.onclick = function () {
        writePreference(readKey, newest);
        renderBriefing();
      };
    }

    function renderCoverageBrief(details, story) {
      details.append(briefingElement("h4", "Coverage briefing"));
      var channels = new Set();
      var list = briefingElement("ul");
      story.members.forEach(function (item) {
        var preview = payload.summaryPreviews?.[item.video.id];
        if (!preview || channels.has(item.channelHandle)) return;
        channels.add(item.channelHandle);
        list.append(briefingElement("li", item.channelLabel + " · Cached summary · " + preview));
      });
      if (list.childElementCount) details.append(list);
      else details.append(briefingElement("p", "Related titles are grouped using publication dates and source metadata."));
      details.append(briefingElement("h4", "Supporting videos"));
    }

    function renderSource(item, story) {
      var id = item.video.id;
      var article = briefingElement("article");
      article.className = "yt-briefing-item";
      var title = briefingElement("a", item.video.title);
      title.href = watchUrl(id);
      title.target = "_blank";
      title.rel = "noopener";
      var channel = briefingElement("a", item.channelLabel);
      channel.href = "https://www.youtube.com/@" + encodeURIComponent(item.channelHandle);
      channel.target = "_blank";
      channel.rel = "noopener";
      var meta = briefingElement("p", "Video metadata · ");
      meta.append(channel, document.createTextNode(" · " + new Date(item.video.publishedAt).toLocaleString()));
      article.append(title, meta);
      var preview = payload.summaryPreviews?.[id];
      if (preview) article.append(briefingElement("p", "Cached summary · " + preview));
      if (summarizeItem) {
        var action = briefingElement("button", preview ? "Read summary" : "Get summary");
        action.type = "button";
        action.className = "yt-refresh";
        action.onclick = function () { summarizeItem(item); };
        article.append(action);
      }
      if (story.members.length > 1) {
        var separate = briefingElement("button", "Separate video");
        separate.type = "button";
        separate.className = "yt-refresh";
        separate.onclick = function () {
          storyHistory.isolated[id] = true;
          storyHistory.membership[id] = "separate-" + id;
          renderBriefing();
        };
        article.append(separate);
      }
      return article;
    }

    function renderLibrary(ctx) {
      if (!viewing) return;
      var available = new Map(normalizeUploads(payload || {}).map(function (item) { return [item.video.id, item]; }));
      var entries = Array.from(viewing.values()).sort(function (a, b) {
        return (b.lastViewedAt || b.updatedAt || "").localeCompare(a.lastViewedAt || a.updatedAt || "");
      });
      var sets = [
        ["ytContinueWatching", function (item) { return item.viewingStatus === "in_progress" && item.positionSeconds > 0; }],
        ["ytSavedVideos", function (item) { return item.saved; }],
        ["ytWatchHistory", function (item) { return item.lastViewedAt || item.legacyOpened; }],
      ];
      sets.forEach(function (section) {
        var root = document.getElementById(section[0]);
        if (libraryView === section[0]) fill();
        function fill() {
          var selected = entries.filter(section[1]);
          if (section[0] === "ytSavedVideos") {
            selected.sort(function (a, b) { return (b.savedAt || "").localeCompare(a.savedAt || ""); });
          }
          var list = selected.map(function (entry) {
            return available.get(entry.videoId) || toItem({
              ...entry, id: entry.videoId, title: entry.title || "YouTube video", state: "video",
            });
          });
          renderGrid(root, list, "No videos yet.", ctx, []);
        }
      });
      document.getElementById("ytLibraryMenu").hidden = false;
    }

    function setFeedMessage(message) {
      payload = null;
      showStreams(false, false);
      Object.values(roots).forEach(function (root) { setMessage(root, message); });
    }

    function beginRequest() {
      if (request) request.abort();
      request = new AbortController();
      refresh.disabled = true;
      refresh.textContent = "Refreshing…";
      syncMenuLabels();
      setStatus("Loading YouTube videos…", window.location.hash !== "#catch-me-up");
      loginLink.hidden = true;
      Object.values(roots).forEach(function (root) { root.setAttribute("aria-busy", "true"); });
      setFeedMessage("Loading YouTube videos…");
      return request.signal;
    }

    function finishRequest(signal) {
      if (signal.aborted) return;
      refresh.disabled = false;
      refresh.textContent = "Refresh feeds";
      Object.values(roots).forEach(function (root) { root.removeAttribute("aria-busy"); });
    }

    function showError(error) {
      var expired = error.status === 401;
      var message = expired ? "Your session expired. Log in again to load feeds." : "Channel feeds are unavailable right now. Open More and choose Refresh feeds to try again.";
      setFeedMessage(message);
      setStatus(message);
      loginLink.hidden = !expired;
    }

    async function fetchJson(url, signal) {
      var res = await fetch(url, { signal: signal, headers: { Accept: "application/json" } });
      if (!res.ok) {
        var error = new Error("Request failed: " + res.status);
        error.status = res.status;
        throw error;
      }
      return res.json();
    }

    function renderFeedHealth(meta) {
      var health = meta?.feedHealth;
      var panel = document.getElementById("ytFeedHealth");
      panel.hidden = !health;
      if (!health) return;
      var rows = [
        ["Tracked sources", meta.trackedSources],
        ["Sources in this view", health.requested],
        ["Available", health.available],
        ["Showing cached uploads", health.cached],
        ["Unavailable", health.failed],
        ["Estimated API units today (Pacific time)", health.quota.used.toLocaleString() + " / " + health.quota.budget.toLocaleString()],
        ["Live status", meta.quotaCoolingDown ? "API cooling down" : meta.liveDetection],
      ];
      var metrics = document.getElementById("ytFeedHealthMetrics");
      metrics.replaceChildren();
      rows.forEach(function (row) {
        var label = document.createElement("dt");
        var value = document.createElement("dd");
        label.textContent = row[0];
        value.textContent = row[1];
        metrics.append(label, value);
      });
    }

    function feedIssue(data) {
      return (data.failedFeeds || []).length > 0 || data.channels.some(function (channel) { return channel.stale; });
    }

    function describeFeed(data) {
      var checked = new Date(data.meta?.generatedAt);
      var note = isNaN(checked.getTime()) ? "Feed loaded." : "Feed checked at " + checked.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) + ".";
      var stale = data.channels.filter(function (channel) { return channel.stale; }).length;
      var failed = (data.failedFeeds || []).length;
      if (stale) note += " " + stale + (stale === 1 ? " channel is" : " channels are") + " showing cached uploads; recent videos may be missing.";
      if (failed) note += " " + failed + (failed === 1 ? " channel could" : " channels could") + " not be loaded.";
      return note;
    }

    function selectedCard() {
      return document.querySelector('.yt-feed-card[aria-current="true"]');
    }

    function cardsFor(id) {
      return Array.from(document.querySelectorAll(".yt-feed-card")).filter(function (card) {
        return card.dataset.videoId === id;
      });
    }

    function play(item) {
      var video = item.video;
      // The video now playing leaves "Up next", as it does on YouTube.
      if (queue) queue.remove(video.id);
      document.querySelectorAll('.yt-feed-card[aria-current="true"]').forEach(function (node) {
        node.removeAttribute("aria-current");
      });
      cardsFor(video.id).forEach(function (node) { node.setAttribute("aria-current", "true"); });
      rememberItem(item);
      watchTitle.textContent = video.title;
      watchChannel.textContent = item.channelLabel;
      watchDetail.textContent = videoDetail(video);
      player.title = "YouTube video: " + video.title;
      playerLink.href = video.url || watchUrl(video.id);
      castUrl.searchParams.set("v", video.id);
      castUrl.searchParams.delete("t");
      castLink.href = castUrl.href;
      resetCopyLink();
      watch.hidden = false;
      document.body.classList.add("yt-focus");
      if (playingId !== video.id) {
        endedFor = null;
        startPlayer(video);
      }
      playingId = video.id;
      playingItem = item;
      syncMenu();
      if (summarizeButton) summarizeButton.hidden = !summarizeItem || !canSummarize(video);
      renderQueue();
      watch.scrollIntoView({ block: "start" });
      watchTitle.focus({ preventScroll: true });
    }

    // Live and upcoming streams have no fixed timeline to come back to.
    function startPlayer(video) {
      var token = ++playToken;
      var trackable = resume && video.state !== "live" && video.state !== "upcoming";
      if (!trackable) {
        if (resume) resume.begin(null);
        player.src = embedUrl(video.id);
        return;
      }
      resume.begin(null);
      player.removeAttribute("src");
      resume.lookup(video.id).then(function (start) {
        if (token !== playToken || playingId !== video.id) return;
        resume.begin(video.id, start);
        player.src = embedUrl(video.id, start);
        if (start) {
          watchDetail.textContent = videoDetail(video) + " \u00b7 Resumed at " + window.YoutubeResume.formatTime(start);
          announce("Resuming at " + window.YoutubeResume.formatTime(start) + ".");
        }
      });
    }

    function onSelect(item) {
      play(item);
    }

    function closeWatch(restoreFocus) {
      if (!playingId) return;
      var card = selectedCard();
      card?.removeAttribute("aria-current");
      stopListening();
      playToken++;
      if (resume) resume.end();
      player.removeAttribute("src");
      watch.hidden = true;
      document.body.classList.remove("yt-focus");
      playingId = null;
      playingItem = null;
      syncMenu();
      renderQueue();
      if (restoreFocus) (card || search).focus();
    }

    /* ---- Movie mode menu ----
       While a video plays the sidebar tucks away so the player gets the
       screen; "Show menu" brings it back and the choice is remembered. */

    var MENU_KEY = "yt:movie:menu";
    var menuShown = false;
    try { menuShown = window.localStorage.getItem(MENU_KEY) === "shown"; } catch (err) { /* default hidden */ }

    function syncMenu() {
      var tucked = !!playingId && !menuShown;
      document.body.classList.toggle("yt-menu-tucked", tucked);
      if (!menuToggle) return;
      menuToggle.textContent = menuShown ? "Hide menu" : "Show menu";
      menuToggle.setAttribute("aria-pressed", menuShown ? "true" : "false");
    }

    menuToggle?.addEventListener("click", function () {
      menuShown = !menuShown;
      try { window.localStorage.setItem(MENU_KEY, menuShown ? "shown" : "hidden"); } catch (err) { /* best effort */ }
      syncMenu();
    });

    /* ---- Copy link ---- */

    function resetCopyLink() {
      if (!copyLinkButton) return;
      window.clearTimeout(copyLinkTimer);
      copyLinkButton.innerHTML = copyLinkLabel;
    }

    function flashCopyLink(label) {
      copyLinkButton.textContent = label;
      window.clearTimeout(copyLinkTimer);
      copyLinkTimer = window.setTimeout(resetCopyLink, 2000);
    }

    function copyTextFallback(text) {
      var field = document.createElement("textarea");
      field.value = text;
      field.setAttribute("readonly", "");
      field.style.position = "fixed";
      field.style.opacity = "0";
      document.body.appendChild(field);
      field.select();
      var ok = false;
      try { ok = document.execCommand("copy"); } catch (_) { ok = false; }
      field.remove();
      return ok;
    }

    function copyVideoLink() {
      var url = playerLink.href;
      if (!url) return;
      var done = function () { flashCopyLink("Link copied \u2713"); announce("Video link copied."); };
      var fail = function () {
        if (copyTextFallback(url)) return done();
        flashCopyLink("Copy failed");
        announce("Could not copy the video link.");
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(done, fail);
      } else {
        fail();
      }
    }

    /* ---- Up next queue ---- */

    function announce(message) {
      if (!queueAnnounce) return;
      queueAnnounce.textContent = "";
      // A fresh text node makes repeated messages ("Added to queue") re-announce.
      window.setTimeout(function () { queueAnnounce.textContent = message; }, 30);
    }

    function toQueueEntry(item) {
      var video = item.video;
      return {
        id: video.id,
        title: video.title,
        channelLabel: item.channelLabel,
        channelHandle: item.channelHandle,
        channelCategory: item.channelCategory,
        thumbnail: video.thumbnail || thumbUrl(video.id),
        url: video.url || watchUrl(video.id),
        state: video.state,
        publishedAt: video.publishedAt,
        scheduledStartTime: video.scheduledStartTime,
      };
    }

    // Prefer the feed's current copy (fresh live/viewer state); fall back to
    // what the queue stored, e.g. a video queued under another category.
    function itemForEntry(entry) {
      if (payload) {
        var lists = [payload.live || [], payload.upcoming || [], payload.videos || []];
        (payload.channels || []).forEach(function (channel) { lists.push(channel.videos || []); });
        for (var i = 0; i < lists.length; i++) {
          var match = lists[i].filter(function (video) { return video && video.id === entry.id; })[0];
          if (match) return toItem(Object.assign({ channelLabel: entry.channelLabel, channelHandle: entry.channelHandle }, match));
        }
      }
      return toItem(entry);
    }

    function toggleQueue(item) {
      if (!queue) return;
      var video = item.video;
      if (queue.has(video.id)) {
        queue.remove(video.id);
        announce("Removed from queue: " + video.title);
      } else if (video.id === playingId) {
        announce("Already playing: " + video.title);
      } else if (queue.add(toQueueEntry(item))) {
        announce("Added to queue: " + video.title + ". " + queue.size() + " in queue.");
      } else {
        announce("The queue is full. Remove a video to add another.");
      }
    }

    function playNext() {
      var entry = queue && queue.shift();
      if (!entry) return false;
      play(itemForEntry(entry));
      return true;
    }

    function autoplayOn() {
      return !queueAutoplay || queueAutoplay.checked;
    }

    function queueRow(entry, index, total) {
      var li = document.createElement("li");
      li.className = "yt-queue-item";
      li.dataset.rowId = entry.id;
      li.draggable = true;

      var pos = document.createElement("span");
      pos.className = "yt-queue-pos";
      pos.setAttribute("aria-hidden", "true");
      pos.textContent = String(index + 1);
      li.appendChild(pos);

      var main = document.createElement("button");
      main.type = "button";
      main.className = "yt-queue-main";
      main.dataset.action = "play";
      main.setAttribute("aria-label", "Play now: " + entry.title + (entry.channelLabel ? " — " + entry.channelLabel : ""));

      var thumb = document.createElement("span");
      thumb.className = "yt-queue-thumb";
      var image = document.createElement("img");
      image.alt = "";
      image.loading = "lazy";
      image.decoding = "async";
      image.addEventListener("error", function () { image.remove(); }, { once: true });
      image.src = entry.thumbnail || thumbUrl(entry.id);
      thumb.appendChild(image);
      if (entry.state === "live" || entry.state === "upcoming") {
        var badge = document.createElement("span");
        badge.className = "yt-badge yt-badge-" + entry.state;
        badge.textContent = entry.state === "live" ? "LIVE" : "UPCOMING";
        thumb.appendChild(badge);
      }
      main.appendChild(thumb);

      var copy = document.createElement("span");
      copy.className = "yt-queue-copy";
      var title = document.createElement("span");
      title.className = "yt-queue-title";
      title.textContent = entry.title;
      title.title = entry.title;
      copy.appendChild(title);
      var meta = document.createElement("span");
      meta.className = "yt-queue-meta";
      meta.textContent = entry.channelLabel || "YouTube";
      copy.appendChild(meta);
      main.appendChild(copy);
      li.appendChild(main);

      var actions = document.createElement("span");
      actions.className = "yt-queue-row-actions";
      [
        ["up", "Move up", "\u2191", index === 0],
        ["down", "Move down", "\u2193", index === total - 1],
        ["remove", "Remove", "\u2715", false],
      ].forEach(function (spec) {
        var button = document.createElement("button");
        button.type = "button";
        button.dataset.action = spec[0];
        button.setAttribute("aria-label", spec[1] + ": " + entry.title);
        button.title = spec[1];
        button.textContent = spec[2];
        button.disabled = spec[3];
        actions.appendChild(button);
      });
      li.appendChild(actions);
      return li;
    }

    function restoreQueueFocus() {
      if (!pendingFocus) return;
      var want = pendingFocus;
      pendingFocus = null;
      var rows = Array.from(queueList.children);
      var row = rows.filter(function (node) { return node.dataset.rowId === want.id; })[0];
      if (!row) row = rows[Math.min(want.index, rows.length - 1)];
      if (!row) { (playingId ? watchTitle : search).focus({ preventScroll: true }); return; }
      var action = row.dataset.rowId === want.id ? want.action : "remove";
      var target = row.querySelector('[data-action="' + action + '"]');
      if (!target || target.disabled) target = row.querySelector('[data-action="up"]:not(:disabled), [data-action="down"]:not(:disabled)') || row.querySelector('[data-action="play"]');
      target.focus({ preventScroll: true });
    }

    function renderQueue() {
      if (!queue) return;
      var entries = queue.list();
      var n = entries.length;
      queueSection.hidden = !n;
      stage.classList.toggle("has-queue", n > 0);
      stage.classList.toggle("is-playing", !!playingId);
      queueCount.textContent = n + (n === 1 ? " video" : " videos") +
        (n && queueSection.classList.contains("is-collapsed") ? " · Next: " + entries[0].title : "");
      queuePlay.hidden = !n || !!playingId;
      playNextButton.hidden = !n;
      if (n) {
        playNextButton.title = "Play next: " + entries[0].title;
        playNextButton.setAttribute("aria-label", "Play next: " + entries[0].title);
      }
      queueList.replaceChildren.apply(queueList, entries.map(function (entry, index) { return queueRow(entry, index, n); }));
      document.querySelectorAll(".yt-queue-toggle").forEach(function (button) {
        syncQueueButton(button, queue.has(button.dataset.queueId));
      });
      restoreQueueFocus();
    }

    function setupQueue() {
      if (!queue) return;
      queue.subscribe(renderQueue);

      queueList.addEventListener("click", function (event) {
        var button = event.target.closest("button[data-action]");
        var row = button && button.closest(".yt-queue-item");
        if (!row) return;
        var id = row.dataset.rowId;
        var index = Array.from(queueList.children).indexOf(row);
        var action = button.dataset.action;
        if (action === "play") {
          var entry = queue.list().filter(function (item) { return item.id === id; })[0];
          if (entry) play(itemForEntry(entry));
          return;
        }
        pendingFocus = { id: id, index: index, action: action };
        if (action === "up") queue.move(id, index - 1);
        else if (action === "down") queue.move(id, index + 1);
        else if (action === "remove") {
          queue.remove(id);
          announce("Removed from queue.");
        }
        // A no-op move leaves no render to consume the focus request.
        pendingFocus = null;
      });

      // Drag a row to reorder, as on YouTube. The arrow buttons cover keyboard use.
      function clearDropMarks() {
        queueList.querySelectorAll(".is-drop-before, .is-drop-after").forEach(function (node) {
          node.classList.remove("is-drop-before", "is-drop-after");
        });
      }
      function dropAfter(row, event) {
        var box = row.getBoundingClientRect();
        return event.clientY > box.top + box.height / 2;
      }
      queueList.addEventListener("dragstart", function (event) {
        var row = event.target.closest && event.target.closest(".yt-queue-item");
        if (!row) return;
        dragId = row.dataset.rowId;
        row.classList.add("is-dragging");
        event.dataTransfer.effectAllowed = "move";
        try { event.dataTransfer.setData("text/plain", dragId); } catch (err) { /* older engines */ }
      });
      queueList.addEventListener("dragover", function (event) {
        var row = event.target.closest && event.target.closest(".yt-queue-item");
        if (!dragId || !row) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        clearDropMarks();
        if (row.dataset.rowId !== dragId) row.classList.add(dropAfter(row, event) ? "is-drop-after" : "is-drop-before");
      });
      queueList.addEventListener("drop", function (event) {
        var row = event.target.closest && event.target.closest(".yt-queue-item");
        if (!dragId || !row) return;
        event.preventDefault();
        var rows = Array.from(queueList.children);
        var from = rows.findIndex(function (node) { return node.dataset.rowId === dragId; });
        var to = rows.indexOf(row) + (dropAfter(row, event) ? 1 : 0);
        if (from !== -1 && from < to) to -= 1;
        var id = dragId;
        dragId = null;
        queue.move(id, to);
      });
      queueList.addEventListener("dragend", function () {
        dragId = null;
        clearDropMarks();
        queueList.querySelectorAll(".is-dragging").forEach(function (node) { node.classList.remove("is-dragging"); });
      });

      queuePlay.addEventListener("click", playNext);
      playNextButton.addEventListener("click", playNext);
      queueClear.addEventListener("click", function () {
        queue.clear();
        announce("Queue cleared.");
        (playingId ? watchTitle : search).focus({ preventScroll: true });
      });

      var COLLAPSED_KEY = "yt:queue:collapsed";
      function setCollapsed(collapsed) {
        queueSection.classList.toggle("is-collapsed", collapsed);
        queueList.hidden = collapsed;
        queueCollapse.setAttribute("aria-expanded", collapsed ? "false" : "true");
        queueCollapse.title = collapsed ? "Expand queue" : "Collapse queue";
      }
      if (queueCollapse) {
        try { setCollapsed(window.localStorage.getItem(COLLAPSED_KEY) === "on"); } catch (err) { /* default open */ }
        queueCollapse.addEventListener("click", function () {
          var collapsed = !queueSection.classList.contains("is-collapsed");
          setCollapsed(collapsed);
          try { window.localStorage.setItem(COLLAPSED_KEY, collapsed ? "on" : "off"); } catch (err) { /* best effort */ }
          renderQueue();
        });
      }

      var AUTOPLAY_KEY = "yt:queue:autoplay";
      try { queueAutoplay.checked = window.localStorage.getItem(AUTOPLAY_KEY) !== "off"; } catch (err) { /* default on */ }
      queueAutoplay.addEventListener("change", function () {
        try { window.localStorage.setItem(AUTOPLAY_KEY, queueAutoplay.checked ? "on" : "off"); } catch (err) { /* best effort */ }
      });

      // Another tab edited the queue.
      window.addEventListener("storage", function (event) {
        if (event.key === queue.key || event.key === null) queue.reload();
      });

      renderQueue();
    }

    /* ---- Player end detection (YouTube iframe postMessage protocol) ---- */

    function postToPlayer(message) {
      try {
        player.contentWindow?.postMessage(JSON.stringify(Object.assign({ id: "ytPlayer", channel: "widget" }, message)), YT_ORIGIN);
      } catch (err) { /* player not ready */ }
    }

    function stopListening() {
      window.clearInterval(listenTimer);
      listenTimer = null;
    }

    function startListening() {
      stopListening();
      heardPlayer = false;
      var tries = 0;
      function ping() {
        if (heardPlayer || ++tries > 30) { stopListening(); return; }
        postToPlayer({ event: "listening" });
      }
      ping();
      listenTimer = window.setInterval(ping, 400);
    }

    player.addEventListener("load", function () {
      if (player.getAttribute("src")) startListening();
    });

    window.addEventListener("message", function (event) {
      if (event.origin !== YT_ORIGIN || event.source !== player.contentWindow) return;
      var data;
      try { data = typeof event.data === "string" ? JSON.parse(event.data) : event.data; } catch (err) { return; }
      if (!data || typeof data !== "object") return;
      if (resume) resume.report(data);
      if (!heardPlayer) {
        heardPlayer = true;
        stopListening();
        postToPlayer({ event: "command", func: "addEventListener", args: ["onStateChange"] });
      }
      var state;
      if (data.event === "onStateChange") state = data.info;
      else if (data.event === "infoDelivery" && data.info && typeof data.info === "object") state = data.info.playerState;
      if (state === 1) endedFor = null;
      if (state !== 0 || !playingId || endedFor === playingId) return;
      endedFor = playingId;
      if (autoplayOn() && queue && queue.size()) playNext();
    });

    async function loadCategory(categoryId, fallbackToAll) {
      var signal = beginRequest();
      try {
        var data = await fetchJson("/api/youtube/channels?categoryId=" + encodeURIComponent(categoryId), signal);
        if (signal.aborted) return;
        renderFeedHealth(data?.meta);
        if (!data || !data.channels || !data.channels.length) {
          var name = data?.selectedCategory?.name;
          var message = categoryId === "all"
            ? "Add your first YouTube channel to start building intelligence feeds."
            : data?.selectedCategory?.mix
              ? "No channels in the " + (name || "selected") + " mix — edit it in Manage channels."
              : "No channels in " + (name || "this category") + " yet — add a channel.";
          setFeedMessage(message);
          setStatus(message);
          return;
        }
        payload = data;
        if (data.channels.some(function (channel) { return !channel.error && !channel.stale; })) {
          var visitKey = "yt:visit:" + categoryId;
          visit = window.YoutubeBriefing.recordVisit(readPreference(visitKey), Date.now());
          writePreference(visitKey, visit);
        } else {
          visit = readPreference("yt:visit:" + categoryId) || window.YoutubeBriefing.recordVisit(null, Date.now());
        }
        feedNote = describeFeed(data);
        renderFeed();
      } catch (error) {
        if (signal.aborted) return;
        if (staleCategoryError(error.status, categoryId)) fallbackToAll(categoryId);
        else showError(error);
      } finally {
        finishRequest(signal);
      }
    }

    function showCategoryPage(category) {
      if (pageTitle) pageTitle.textContent = category.name;
      if (backLink) backLink.hidden = false;
      document.title = category.name + " \u00b7 YouTube Intelligence \u00b7 Market Command";
    }

    async function loadFeeds() {
      select.disabled = true;
      var signal = beginRequest();
      try {
        var config = await fetchJson("/api/youtube/channels/config", signal);
        if (signal.aborted) return;
        var categories = config.categories || [];
        var mixes = config.mixes || [];

        function hasCategory(id) {
          return id === "all" || categories.concat(mixes).some(function (view) { return view.id === id; });
        }
        function fallbackToAll(staleId) {
          function keep(view) { return view.id !== staleId; }
          categories = categories.filter(keep);
          mixes = mixes.filter(keep);
          setupCategoryFilter(select, categories, "all", choose, mixes);
          choose("all");
        }
        // Picking a category opens its own page; All and mixes, which have no
        // page, filter the main page in place.
        function choose(id) {
          if (categories.some(function (view) { return view.id === id; })) return goTo(id);
          storeCategory(id);
          closeWatch(false);
          loadCategory(id, fallbackToAll);
        }
        function goTo(id) {
          var category = categories.find(function (view) { return view.id === id; });
          if (category) window.location.assign(categoryPageHref(category));
          else window.location.assign("/youtube-v2.html" + "?category=" + encodeURIComponent(id || "all"));
        }

        // A category page is locked to its category: the picker moves between
        // pages instead of filtering in place, and it leaves the main page's
        // remembered category alone.
        if (pageKey) {
          var pageCategory = findPageCategory(categories, pageKey);
          renderCategoryPages(categoryPages, categories, pageCategory ? pageCategory.id : "", mixes);
          if (!pageCategory) {
            setupCategoryFilter(select, categories, "all", goTo, mixes);
            select.value = "";
            select.disabled = false;
            var missing = "There is no YouTube category page called \u201c" + pageKey + "\u201d. Pick a category above.";
            setFeedMessage(missing);
            setStatus(missing);
            finishRequest(signal);
            return;
          }
          showCategoryPage(pageCategory);
          setupCategoryFilter(select, categories, pageCategory.id, goTo, mixes);
          select.disabled = false;
          loadCategory(pageCategory.id, function () { window.location.assign("/youtube-v2.html"); });
          return;
        }

        // The Intelligence Portal's link wins over the remembered category on entry.
        var linked = resolveLinkedView(new URL(window.location.href).searchParams.get("category"), categories, mixes);
        var stored = readStoredCategory();
        var activeId = hasCategory(linked) && !select.onchange ? linked : stored;
        if (!hasCategory(activeId)) activeId = "all";
        storeCategory(activeId);
        renderCategoryPages(categoryPages, categories, null, mixes);
        setupCategoryFilter(select, categories, activeId, choose, mixes);
        select.disabled = false;
        loadCategory(activeId, fallbackToAll);
      } catch (error) {
        if (!signal.aborted) {
          select.disabled = !select.onchange;
          showError(error);
          finishRequest(signal);
        }
      }
    }

    // A [mm:ss] link in a summary plays the video from that point in the
    // page's own player instead of leaving for youtube.com.
    function seekTo(item, seconds) {
      if (playingId !== item.video.id) play(item);
      endedFor = null;
      playToken++;
      if (resume) resume.begin(item.video.state === "live" ? null : item.video.id, seconds);
      player.src = embedUrl(item.video.id, seconds);
      window.YoutubeSummary.close();
      watch.scrollIntoView({ block: "start" });
      return true;
    }

    if (window.YoutubeSummary) {
      summarizeItem = function (item) {
        window.YoutubeSummary.open({
          video: item.video,
          channelLabel: item.channelLabel,
          category: item.channelCategory,
          onRead: viewing ? function () { return updateViewing(item, "summary-read"); } : null,
          onGenerated: function (entry) {
            if (!payload) return;
            var previews = payload.summaryPreviews || (payload.summaryPreviews = {});
            if (entry.preview) previews[item.video.id] = entry.preview;
            else delete previews[item.video.id];
            renderFeed();
          },
          onTimestamp: function (seconds) { return seekTo(item, seconds); },
        });
      };
      summarizeButton?.addEventListener("click", function () {
        if (playingItem) summarizeItem(playingItem);
      });
    }
    if (summarizeButton) summarizeButton.hidden = true;

    search.addEventListener("input", renderFeed);
    refresh.addEventListener("click", loadFeeds);
    document.getElementById("ytCloseWatch").addEventListener("click", function () { closeWatch(true); });
    copyLinkButton?.addEventListener("click", copyVideoLink);
    document.addEventListener("keydown", function (event) {
      // Shift+N plays the next queued video, as on YouTube.
      if (event.key === "N" && event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey && !event.defaultPrevented) {
        var target = event.target;
        var typing = target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
        if (!typing && playingId && queue && queue.size()) {
          event.preventDefault();
          playNext();
        }
        return;
      }
      // Escape leaves focus mode unless a dialog (e.g. Manage channels) owns the key.
      if (event.key !== "Escape" || event.defaultPrevented || !playingId) return;
      if (document.querySelector('.manage-overlay, [role="dialog"][aria-modal="true"]')) return;
      closeWatch(true);
    });
    window.addEventListener("focus", function () { loadViewing(false); });
    loadViewing(true);
    briefingPeriod.addEventListener("change", function () { storyLimit = 24; renderBriefing(); });
    var storedRank = readPreference("yt:story-rank");
    if (Array.from(storyRank.options).some(function (option) { return option.value === storedRank; })) storyRank.value = storedRank;
    storyRank.addEventListener("change", function () {
      writePreference("yt:story-rank", storyRank.value);
      storyLimit = 24;
      renderBriefing();
    });
    window.addEventListener("hashchange", showView);
    showView();
    setupQueue();
    loadFeeds();

    var manage = document.getElementById("ytManageChannels");
    if (manage && window.YoutubeChannelsAdmin) {
      manage.addEventListener("click", function () {
        window.YoutubeChannelsAdmin.open({
          // Open on the category this page is showing, so a channel added from
          // here lands in it without picking it again.
          categoryId: select.value,
          // Channel management changes the category counts and the feed.
          onChange: loadFeeds,
        });
      });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
