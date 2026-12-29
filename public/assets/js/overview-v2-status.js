/* Overview v2 — top-of-page status.
 *
 *   News desks     the four desk briefings (phone upload or Reporter run,
 *                  whichever is newer), in a tab that collapses to one line
 *                  showing when the last report ran.
 *   System status  how many Active Trades, Potential Trades, Trade Notes,
 *                  My Layouts and My Presets there are, with the last 24 hours in small
 *                  print and the last run / update time.
 *   Market Matrix  the four Market Matrix panels as sparklines, in the same
 *                  symbols and timeframes as the full page's saved workspace.
 *
 * Read-only: every request is a GET the full pages already make. A failed
 * source says so on its own tile; nothing is shown as 0 when it is unknown.
 */
(function () {
  "use strict";

  var esc = window.ScreenerUI.escapeHtml;
  var freshness = window.BriefingFreshness;
  var DAY_MS = 24 * 60 * 60 * 1000;
  var NEWS_OPEN_KEY = "overviewV2.newsOpen";

  function getJson(url) {
    return fetch(url, { headers: { Accept: "application/json" }, credentials: "same-origin" }).then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    });
  }

  function time(value) {
    var at = typeof value === "number" ? value : value ? new Date(value).getTime() : NaN;
    return isFinite(at) ? at : null;
  }

  function ago(at) {
    var ms = Date.now() - at;
    if (ms < 60 * 1000) return "just now";
    var mins = Math.floor(ms / 60000);
    if (mins < 60) return mins + "m ago";
    var hours = Math.floor(mins / 60);
    if (hours < 48) return hours + "h ago";
    return Math.floor(hours / 24) + "d " + (hours % 24) + "h ago";
  }

  function stamp(at) {
    return new Date(at).toLocaleString(undefined, {
      weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short",
    });
  }

  function timeTag(at, cls) {
    var iso = new Date(at).toISOString();
    return '<time class="' + cls + '" datetime="' + iso + '" title="' + esc(stamp(at)) + '">' + esc(stamp(at)) + "</time>";
  }

  // ── News desks ─────────────────────────────────────────────
  var DESKS = [
    { key: "geopolitics", section: "geopolitics", label: "Geopolitics", icon: "🌐" },
    { key: "economics", section: "economics", label: "Economics", icon: "🏛️" },
    { key: "stocks", section: "markets", label: "Stocks", icon: "📈" },
    { key: "crypto", section: "crypto", label: "Crypto", icon: "₿" },
  ];
  var newsEl = document.getElementById("ov2-news");
  var desksEl = document.getElementById("ov2-desks");
  var newsLastEl = document.getElementById("ov2-news-last");
  var deskRuns = null;

  function renderDesks() {
    if (!deskRuns) return;
    var newest = null;
    desksEl.innerHTML = deskRuns.map(function (desk) {
      var at = desk.at;
      if (at && (!newest || at > newest.at)) newest = desk;
      var iso = at ? new Date(at).toISOString() : null;
      var tone = freshness.state(iso);
      var meta = tone === "empty" ? "No run recorded" : (desk.reporter ? "⚡ " : "📱 ") + ago(at) + " · " + freshness.label(iso);
      return '<a class="ov2-desk ' + tone + '" href="/briefings/' + desk.key + '" data-news-desk="' + desk.key + '" aria-haspopup="dialog" aria-controls="ov2-news-review">' +
        '<span class="ov2-desk-name">' + esc(desk.icon + " " + desk.label) + "</span>" +
        '<span class="ov2-desk-meta">' + esc(meta) + "</span>" +
        (at ? timeTag(at, "ov2-desk-time") : '<span class="ov2-desk-time">' + (desk.failed ? "Source unavailable" : "&nbsp;") + "</span>") +
        "</a>";
    }).join("");
    newsLastEl.innerHTML = newest
      ? "Last report " + esc(ago(newest.at)) + " · " + esc(newest.label) + " · " + timeTag(newest.at, "ov2-news-stamp")
      : "No report recorded";
  }

  function loadDesks() {
    var phone = getJson("/api/phone-briefings").then(function (data) { return data.categories || []; }, function () { return null; });
    var reporter = Promise.all(DESKS.map(function (desk) {
      return getJson("/api/daily-report/generations?section=" + desk.section + "&limit=1")
        .then(function (data) { return (data.generations || [])[0] || null; }, function () { return undefined; });
    }));
    return Promise.all([phone, reporter]).then(function (results) {
      var categories = results[0] || [];
      deskRuns = DESKS.map(function (desk, i) {
        var cat = categories.filter(function (c) { return c.key === desk.key; })[0];
        var phoneAt = time(cat && cat.latest && cat.latest.receivedAt);
        var run = results[1][i];
        var runAt = time(run && run.generatedAt);
        var useReporter = runAt !== null && (phoneAt === null || runAt > phoneAt);
        return {
          key: desk.key, label: desk.label, icon: desk.icon,
          at: useReporter ? runAt : phoneAt,
          reporter: useReporter,
          failed: results[0] === null && run === undefined,
          partial: results[0] === null || run === undefined,
          title: useReporter ? null : cat && cat.latest && cat.latest.title,
          text: useReporter ? run.content : cat && cat.latest && cat.latest.text,
          noBriefing: Boolean(useReporter && run.noBriefing),
        };
      });
      renderDesks();
    });
  }

  desksEl.addEventListener("click", function (event) {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    var link = event.target.closest("[data-news-desk]");
    if (!link || !deskRuns || !window.OverviewNewsReview) return;
    var desk = deskRuns.filter(function (item) { return item.key === link.getAttribute("data-news-desk"); })[0];
    if (desk && window.OverviewNewsReview.open(desk)) event.preventDefault();
  });

  try { if (localStorage.getItem(NEWS_OPEN_KEY) === "0") newsEl.open = false; } catch (e) { /* private mode */ }
  newsEl.addEventListener("toggle", function () {
    try { localStorage.setItem(NEWS_OPEN_KEY, newsEl.open ? "1" : "0"); } catch (e) { /* private mode */ }
  });

  // ── System status ──────────────────────────────────────────
  var systemEl = document.getElementById("ov2-system");
  // Order: Active Trades, Potential Trades, Trade Notes, My Layouts, My Presets. The big
  // number is how many there are; the small print is the last 24 hours.
  var SYSTEMS = [
    {
      // Same trades as the Generation Log's Active trades list.
      id: "trades", label: "Active Trades", href: "#ov2-trades", verb: "Last logged",
      load: function (cycle) {
        return cycle.journal.then(function () {
          if (trades.journal === null) throw new Error(trades.error || "Trade Journal unavailable");
          var active = tradeBuckets().active;
          var logged = countSince(active, "loggedAt");
          return {
            count: active.length, unit: active.length === 1 ? "open trade" : "open trades",
            note: "+" + logged + " logged in 24h", at: newestOf(active, "loggedAt"),
          };
        });
      },
    },
    {
      // Same setups as the Generation Log's Potential trades list (journal
      // signals not yet taken + recent BUY/SELL layout reads); the Potential
      // Buys screenshot count stays as small print.
      id: "buys", label: "Potential Trades", href: "#ov2-trades", verb: "Last updated",
      load: function (cycle) {
        var shots = getJson("/api/potential-buys/summary").then(function (data) { return data; }, function () { return null; });
        return Promise.all([cycle.journal, cycle.layouts, shots]).then(function (results) {
          var summary = results[2];
          if (trades.journal === null && gen.layouts.entries === null) throw new Error(trades.error || gen.layouts.error || "Trades unavailable");
          var buckets = tradeBuckets();
          var count = buckets.pending.length + buckets.setups.length;
          var newest = Math.max(newestOf(buckets.pending, "loggedAt") || 0, buckets.setups.length ? buckets.setups[0].latest.at : 0);
          var notes = [];
          if (trades.journal === null) notes.push("Journal unavailable");
          if (summary && typeof summary.total === "number") notes.push(summary.total + (summary.total === 1 ? " screenshot" : " screenshots") + " saved");
          return { count: count, unit: count === 1 ? "setup" : "setups", note: notes.join(" · "), at: newest || null };
        });
      },
    },
    {
      // Your Trade notes (screenshots + write-ups), the same entries as the
      // Trade notes page and the list under Potential trades.
      id: "notes", label: "Trade Notes", href: "/trade-notes.html", verb: "Last posted",
      load: function (cycle) {
        return cycle.notes.then(function () {
          if (tradeNotes.entries === null) throw new Error(tradeNotes.error || "Trade notes unavailable");
          var entries = tradeNotes.entries;
          var posted = countSince(entries, "createdAt");
          var open = entries.filter(function (entry) { return !entry.outcome; }).length;
          return {
            count: entries.length, unit: entries.length === 1 ? "note" : "notes",
            note: "+" + posted + " posted in 24h · " + open + " open",
            at: newestOf(entries, "createdAt"),
          };
        });
      },
    },
    {
      id: "layouts", label: "My Layouts", href: "/layout-analysis.html", verb: "Last run",
      load: function (cycle) {
        var done = loadGeneration("layouts", "/api/layout-analysis", "/api/layout-analysis/log", function (data) {
          gen.layouts.configured = data.layouts || [];
          return gen.layouts.configured.length;
        });
        done.then(cycle.layoutsSettled, cycle.layoutsSettled);
        return done.then(generationSummary);
      },
    },
    {
      id: "presets", label: "My Presets", href: "/ai-analysis.html", verb: "Last run",
      load: function () {
        return loadGeneration("presets", "/api/ai-analysis", "/api/ai-analysis/log", function (data) {
          gen.presets.presets = data.presets || [];
          gen.presets.intervals = data.availableIntervals || [];
          return gen.presets.presets.length;
        }).then(generationSummary);
      },
    },
  ];

  function newestOf(items, field) {
    var best = null;
    (items || []).forEach(function (item) {
      var at = time(item && item[field]);
      if (at !== null && (best === null || at > best)) best = at;
    });
    return best;
  }

  function countSince(items, field) {
    var since = Date.now() - DAY_MS;
    return (items || []).filter(function (item) { var at = time(item && item[field]); return at !== null && at >= since; }).length;
  }

  // Count = saved layouts / presets; small print = runs in the last 24 hours
  // (the generation logs keep the latest 200 runs), time = the newest run.
  function generationSummary(result) {
    var runs = countSince(result.entries, "generatedAt");
    return {
      count: result.listed, unit: "saved",
      note: result.entries ? runs + (runs === 1 ? " run" : " runs") + " in 24h" : "Runs unavailable",
      at: newestOf(result.entries, "generatedAt"),
    };
  }

  function systemShell(sys) {
    return '<a class="ov2-sys" id="ov2-sys-' + sys.id + '" href="' + sys.href + '">' +
      '<span class="ov2-sys-label">' + esc(sys.label) + "</span>" +
      '<span class="ov2-sys-count">…</span><span class="ov2-sys-when">Loading…</span></a>';
  }

  function loadSystem(sys, cycle) {
    var tile = document.getElementById("ov2-sys-" + sys.id);
    var countEl = tile.querySelector(".ov2-sys-count");
    var whenEl = tile.querySelector(".ov2-sys-when");
    return sys.load(cycle).then(function (result) {
      var known = typeof result.count === "number" && isFinite(result.count);
      countEl.innerHTML = known
        ? "<strong>" + esc(result.count) + "</strong> " + esc(result.unit)
        : "<strong>—</strong>";
      var note = result.note ? "<em>" + esc(result.note) + "</em> · " : "";
      whenEl.className = "ov2-sys-when" + (result.at ? "" : " ov2-flat");
      whenEl.innerHTML = note + (result.at
        ? esc(sys.verb + " " + ago(result.at)) + " · " + timeTag(result.at, "ov2-sys-stamp")
        : esc(sys.verb === "Last run" ? "No run recorded" : "Nothing saved yet"));
    }, function (err) {
      countEl.innerHTML = "<strong>—</strong>";
      whenEl.className = "ov2-sys-when ov2-warn";
      whenEl.textContent = "Unavailable (" + err.message + ")";
    });
  }

  systemEl.innerHTML = SYSTEMS.map(systemShell).join("");

  // ── Generation widget: My Layouts / Presets ─────────────────
  // Two tabs over the same layout: timeframe tiles on top (latest verdict
  // each), the generation log below. My Layouts shows one tile per saved
  // layout; Presets has a symbol dropdown and one tile per timeframe for
  // that symbol. Selecting a tile filters the log. Shares the status tiles'
  // reads; opening Overview never generates anything.
  var layoutLogEl = document.getElementById("ov2-generation-log");
  var presetsEl = document.getElementById("ov2-presets");
  var filterLabelEl = document.getElementById("ov2-generation-filter");
  var openLinkEl = document.getElementById("ov2-generation-open");
  var subtitleEl = document.getElementById("ov2-generation-subtitle");
  var symbolWrapEl = document.getElementById("ov2-generation-symbol-wrap");
  var symbolEl = document.getElementById("ov2-generation-symbol");
  var viewEl = document.getElementById("ov2-generation-view");
  var GEN_TABS = ["layouts", "presets"];
  var tabEls = GEN_TABS.map(function (name) { return document.getElementById("ov2-gen-tab-" + name); });
  var GEN_TAB_KEY = "overviewV2.generationTab";
  var GEN_SYMBOL_KEY = "overviewV2.generationSymbol";
  var TF_UNIT_MS = { s: 1e3, m: 6e4, h: 36e5, d: 864e5, w: 6048e5, mo: 2592e6, y: 31536e6 };
  var gen = {
    tab: "layouts",
    layouts: { entries: null, configured: [], error: null, active: null },
    presets: { entries: null, presets: [], intervals: [], error: null, symbol: null, active: null },
  };
  try {
    if (localStorage.getItem(GEN_TAB_KEY) === "presets") gen.tab = "presets";
    gen.presets.symbol = localStorage.getItem(GEN_SYMBOL_KEY);
  } catch (e) { /* private mode */ }

  // "BTC 4h" → { symbol: "BTC", tf: "4h", ms }. Labels without a trailing
  // timeframe keep their full text and sort after the ones with one.
  function parseTimeframe(label) {
    var text = String(label || "").trim();
    var match = text.match(/^(.*?)[\s·\-_/]+(\d*)\s*(mo|[smhdwy]|M)$/i) || text.match(/^(.*?)[\s·\-_/]+(\d+)()$/);
    if (!match) return { symbol: text, tf: "", ms: Infinity };
    var unit = match[3] === "M" ? "mo" : (match[3] || "m").toLowerCase();
    var count = match[2] ? parseInt(match[2], 10) : 1;
    var tf = (match[2] || "1") + (unit === "mo" ? "M" : unit === "h" || unit === "m" || unit === "s" ? unit : unit.toUpperCase());
    return { symbol: match[1].trim() || text, tf: tf, ms: count * TF_UNIT_MS[unit] };
  }

  function latestOf(entries) {
    var best = null;
    (entries || []).forEach(function (entry) {
      var at = time(entry.generatedAt);
      if (at !== null && (!best || at > best.at)) best = { at: at, verdict: entry.verdict };
    });
    return best;
  }

  function verdictOf(value) {
    return ["BUY", "SELL", "HOLD"].indexOf(value) !== -1 ? value : "NO CALL";
  }

  function verdictChip(value, extraClass) {
    var verdict = verdictOf(value);
    var tone = verdict === "NO CALL" ? "" : " aia-verdict--" + verdict.toLowerCase();
    return '<span class="aia-verdict ' + extraClass + tone + '">' + verdict + "</span>";
  }

  // My Layouts tiles: configured layouts plus any layout seen in the log
  // (so the strip still works if the layout list fails), shortest first.
  function layoutTiles() {
    var state = gen.layouts;
    var byId = {};
    var order = [];
    function add(id, label) {
      if (!id || byId[id]) return;
      byId[id] = { id: id, label: label || id };
      order.push(id);
    }
    state.configured.forEach(function (layout) { add(layout.id, layout.label); });
    (state.entries || []).forEach(function (entry) { add(entry.layoutId, entry.label); });
    return order.map(function (id, i) {
      var tile = byId[id];
      var parsed = parseTimeframe(tile.label);
      return {
        id: id, label: tile.label, tf: parsed.tf || tile.label, sub: parsed.tf ? parsed.symbol : "", ms: parsed.ms, index: i,
        latest: latestOf((state.entries || []).filter(function (e) { return e.layoutId === id; })),
        href: "/layout-analysis.html?layout=" + encodeURIComponent(id),
      };
    }).sort(function (a, b) { return a.ms - b.ms || a.index - b.index; });
  }

  // Presets symbols: the configured presets, then any other symbol in the log.
  function presetSymbols() {
    var state = gen.presets;
    var seen = {};
    var list = [];
    function add(symbol, label) {
      if (!symbol || seen[symbol]) return;
      seen[symbol] = true;
      list.push({ symbol: symbol, label: label || symbol });
    }
    state.presets.forEach(function (p) { add(p.symbol, p.label); });
    (state.entries || []).forEach(function (e) { add(e.symbol, e.label); });
    return list;
  }

  function presetTiles() {
    var state = gen.presets;
    var symbolEntries = (state.entries || []).filter(function (e) { return e.symbol === state.symbol; });
    var intervals = state.intervals.slice();
    symbolEntries.forEach(function (e) { if (e.interval && intervals.indexOf(e.interval) === -1) intervals.push(e.interval); });
    var label = (presetSymbols().filter(function (s) { return s.symbol === state.symbol; })[0] || {}).label || state.symbol;
    return intervals.map(function (interval, i) {
      return {
        id: interval, label: label + " " + interval, tf: interval, sub: "", ms: parseTimeframe("x " + interval).ms, index: i,
        latest: latestOf(symbolEntries.filter(function (e) { return e.interval === interval; })),
        href: "/ai-analysis.html",
      };
    }).sort(function (a, b) { return a.ms - b.ms || a.index - b.index; });
  }

  function renderTiles(tiles, active) {
    var todayKey = new Date().toDateString();
    presetsEl.innerHTML = tiles.map(function (tile) {
      var latest = tile.latest;
      var isToday = latest && new Date(latest.at).toDateString() === todayKey;
      var when = latest
        ? '<time class="ov2-preset-when' + (isToday ? " is-today" : "") + '" datetime="' + new Date(latest.at).toISOString() + '">' + esc(ago(latest.at)) + "</time>"
        : '<span class="ov2-preset-when">' + (gen.tab === "presets" ? "Not generated" : "Not captured yet") + "</span>";
      return '<button type="button" class="ov2-preset" data-preset="' + esc(tile.id) + '" aria-pressed="' + (tile.id === active) + '"' +
        ' title="' + esc(tile.label + (latest ? " · " + verdictOf(latest.verdict) + " · " + stamp(latest.at) : "")) + '">' +
        '<span class="ov2-preset-top"><span class="ov2-preset-tf">' + esc(tile.tf) + "</span>" +
        (latest ? verdictChip(latest.verdict, "") : "") + "</span>" +
        (tile.sub ? '<span class="ov2-preset-sym">' + esc(tile.sub) + "</span>" : "") +
        when + "</button>";
    }).join("");
  }

  function renderSymbolSelect() {
    var symbols = presetSymbols();
    var state = gen.presets;
    if (!symbols.some(function (s) { return s.symbol === state.symbol; })) state.symbol = symbols.length ? symbols[0].symbol : null;
    symbolEl.innerHTML = symbols.map(function (s) {
      return '<option value="' + esc(s.symbol) + '"' + (s.symbol === state.symbol ? " selected" : "") + ">" + esc(s.label) + "</option>";
    }).join("");
    symbolEl.disabled = !symbols.length;
  }

  function renderGeneration() {
    var isPresets = gen.tab === "presets";
    var state = gen[gen.tab];
    tabEls.forEach(function (tab, i) {
      var on = GEN_TABS[i] === gen.tab;
      tab.setAttribute("aria-selected", String(on));
      tab.tabIndex = on ? 0 : -1;
    });
    symbolWrapEl.hidden = !isPresets;
    subtitleEl.textContent = isPresets ? "AI Analysis presets: pick a timeframe to view its chart" : "Saved layouts: pick one to view its chart";
    presetsEl.setAttribute("aria-label", isPresets ? "Timeframes for the selected preset — select one to view its chart" : "Saved layouts by timeframe — select one to view its chart");

    if (state.entries === null) {
      if (state.error) {
        presetsEl.innerHTML = '<p class="ov2-note ov2-warn" role="status">' + (isPresets ? "Presets" : "Layouts") + " unavailable.</p>";
        layoutLogEl.innerHTML = '<p class="ov2-note ov2-warn" role="status">Failed to load ' + (isPresets ? "runs" : "captures") +
          " (" + esc(state.error) + "). Use Refresh all to retry.</p>";
      } else {
        presetsEl.innerHTML = '<p class="ov2-note" role="status">Loading…</p>';
        layoutLogEl.innerHTML = '<p class="ov2-note" role="status">Loading…</p>';
      }
      if (isPresets) renderSymbolSelect();
      renderView(null);
      filterLabelEl.textContent = "Recent runs";
      return;
    }

    if (isPresets) renderSymbolSelect();
    var tiles = isPresets ? presetTiles() : layoutTiles();
    if (state.active && !tiles.some(function (t) { return t.id === state.active; })) state.active = null;
    var tile = tiles.filter(function (t) { return t.id === state.active; })[0];

    if (tiles.length) renderTiles(tiles, state.active);
    else presetsEl.innerHTML = '<p class="ov2-note" role="status">' + (isPresets ? "No presets configured." : "No saved layouts. Add them to AI_ANALYSIS_LAYOUTS.") + "</p>";

    var entries;
    var scope;
    if (isPresets) {
      var symbolLabel = (presetSymbols().filter(function (sym) { return sym.symbol === state.symbol; })[0] || {}).label || "";
      entries = state.entries.filter(function (e) { return e.symbol === state.symbol && (!tile || e.interval === tile.id); })
        .map(function (e) { return { verdict: e.verdict, generatedAt: e.generatedAt, label: (e.label || e.symbol) + " " + e.interval }; });
      scope = tile ? tile.label : symbolLabel + " · all timeframes";
      openLinkEl.href = "/ai-analysis.html";
      openLinkEl.textContent = "Open Presets ↗";
    } else {
      entries = state.entries.filter(function (e) { return !tile || e.layoutId === tile.id; });
      scope = tile ? tile.label : "all layouts";
      openLinkEl.href = tile ? tile.href : "/layout-analysis.html#aia-log";
      openLinkEl.textContent = tile ? "Open " + tile.tf + " ↗" : "Full log ↗";
    }
    filterLabelEl.textContent = "Recent " + (isPresets ? "runs" : "captures") + " · " + scope;
    renderView(tile, viewSource(tile, isPresets));
    renderLayoutLog(entries, tile ? tile.label : null);
  }

  // The selected tile's latest capture: the newest log entry (each one keeps
  // its chart and read), or the layout's saved result if that is newer.
  function viewSource(tile, isPresets) {
    if (!tile) return null;
    var state = gen[gen.tab];
    var pool = (state.entries || []).filter(function (e) {
      return isPresets ? e.symbol === state.symbol && e.interval === tile.id : e.layoutId === tile.id;
    });
    if (!isPresets) {
      var saved = state.configured.filter(function (l) { return l.id === tile.id; })[0];
      if (saved && saved.generatedAt) pool = pool.concat([saved]);
    }
    var best = null;
    pool.forEach(function (e) {
      var at = time(e.generatedAt);
      if (at !== null && (!best || at > best.at)) best = { at: at, entry: e };
    });
    return { entry: best ? best.entry : null, at: best ? best.at : null, url: !isPresets && (state.configured.filter(function (l) { return l.id === tile.id; })[0] || {}).url };
  }

  function renderRead(text) {
    return esc(String(text || "").trim()).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
      .split(/\n{2,}/).map(function (para) { return "<p>" + para.replace(/\n/g, "<br>") + "</p>"; }).join("");
  }

  function renderView(tile, source) {
    if (!tile) {
      viewEl.hidden = true;
      viewEl.innerHTML = "";
      return;
    }
    var isPresets = gen.tab === "presets";
    var entry = source && source.entry;
    var openHref = isPresets ? "/ai-analysis.html" : tile.href;
    var links = '<a href="' + esc(openHref) + '">Open in ' + (isPresets ? "Presets" : "My Layouts") + " ↗</a>" +
      (source && source.url && /^https?:\/\//.test(source.url) ? '<a href="' + esc(source.url) + '" target="_blank" rel="noopener">TradingView ↗</a>' : "");
    viewEl.hidden = false;
    if (!entry) {
      viewEl.innerHTML = '<div class="ov2-view-empty"><p class="ov2-note" role="status">' + esc(tile.label) + " has no " +
        (isPresets ? "run" : "capture") + " yet. " + (isPresets ? "Generate it on Presets." : "Capture it on My Layouts.") + '</p><div class="ov2-view-links">' + links + "</div></div>";
      return;
    }
    var chartUrl = typeof entry.chartUrl === "string" && /^(https?:\/\/|\/)/.test(entry.chartUrl) ? entry.chartUrl : "";
    var chart = chartUrl
      ? '<a class="ov2-view-chart" href="' + esc(chartUrl) + '" target="_blank" rel="noopener" title="Open full-size chart">' +
        '<img src="' + esc(chartUrl) + '" alt="' + esc(tile.label) + ' chart, open full size" loading="lazy" /></a>'
      : '<div class="ov2-view-chart ov2-view-nochart">No chart image saved</div>';
    viewEl.innerHTML = chart +
      '<div class="ov2-view-body">' +
        '<div class="ov2-view-head">' + verdictChip(entry.verdict, "") + "<strong>" + esc(tile.label) + "</strong>" +
          '<time datetime="' + new Date(source.at).toISOString() + '" title="' + esc(stamp(source.at)) + '">' + esc(ago(source.at)) + "</time></div>" +
        '<div class="ov2-view-read aia-analysis" tabindex="0">' + (entry.analysis ? renderRead(entry.analysis) : '<p class="ov2-flat">No written read saved.</p>') + "</div>" +
        '<div class="ov2-view-links">' + links + "</div>" +
      "</div>";
  }

  // A capture's image can outlive its file (only the newest is kept on disk).
  viewEl.addEventListener("error", function (event) {
    var img = event.target;
    if (!img || img.tagName !== "IMG") return;
    var box = img.closest(".ov2-view-chart");
    if (box) box.outerHTML = '<div class="ov2-view-chart ov2-view-nochart">Chart image no longer available</div>';
  }, true);

  function setGenTab(tab, focus) {
    gen.tab = tab;
    try { localStorage.setItem(GEN_TAB_KEY, tab); } catch (e) { /* private mode */ }
    renderGeneration();
    if (focus) document.getElementById("ov2-gen-tab-" + tab).focus();
  }

  tabEls.forEach(function (tab, i) {
    tab.addEventListener("click", function () { setGenTab(GEN_TABS[i], false); });
    tab.addEventListener("keydown", function (event) {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight" && event.key !== "Home" && event.key !== "End") return;
      event.preventDefault();
      var next = event.key === "Home" ? 0 : event.key === "End" ? tabEls.length - 1 : (i + (event.key === "ArrowRight" ? 1 : -1) + tabEls.length) % tabEls.length;
      setGenTab(GEN_TABS[next], true);
    });
  });

  symbolEl.addEventListener("change", function () {
    gen.presets.symbol = symbolEl.value;
    gen.presets.active = null;
    try { localStorage.setItem(GEN_SYMBOL_KEY, symbolEl.value); } catch (e) { /* private mode */ }
    renderGeneration();
  });

  presetsEl.addEventListener("click", function (event) {
    var tile = event.target.closest("[data-preset]");
    if (!tile) return;
    var id = tile.getAttribute("data-preset");
    var state = gen[gen.tab];
    state.active = state.active === id ? null : id;
    renderGeneration();
    var again = presetsEl.querySelector('[data-preset="' + (window.CSS && CSS.escape ? CSS.escape(id) : id) + '"]');
    if (again && again.focus) again.focus();
  });

  // Called by the status loaders. The list read only adds tiles with no run
  // yet; if it fails, tiles come from the log alone. Resolves with the list
  // count (null if the list failed) and the log entries (null if the log
  // failed); rejects only when both fail.
  function loadGeneration(tab, listUrl, logUrl, applyList) {
    var state = gen[tab];
    var list = getJson(listUrl).then(applyList, function () { return null; /* log-only tiles */ });
    var log = getJson(logUrl).then(function (data) {
      state.entries = data.entries || [];
      state.error = null;
      list.then(function () { if (gen.tab === tab) renderGeneration(); if (tab === "layouts") renderTrades(); });
      if (gen.tab === tab) renderGeneration();
      if (tab === "layouts") renderTrades();
      return { entries: state.entries };
    }, function (err) {
      state.entries = null;
      state.error = err.message;
      if (gen.tab === tab) renderGeneration();
      return { entries: null, error: err };
    });
    return Promise.all([list, log]).then(function (results) {
      var listed = typeof results[0] === "number" ? results[0] : null;
      if (listed === null && results[1].error) throw results[1].error;
      return { listed: listed, entries: results[1].entries };
    });
  }

  function renderLayoutLog(entries, scopeLabel) {
    var recent = (entries || []).slice().sort(function (a, b) {
      return (time(b.generatedAt) || 0) - (time(a.generatedAt) || 0);
    }).slice(0, 12);
    if (!recent.length) {
      var none = gen.tab === "presets" ? "No runs" : "No captures";
      layoutLogEl.innerHTML = '<p class="ov2-note" role="status">' +
        (scopeLabel ? none + " of " + esc(scopeLabel) + " yet." : gen.tab === "presets" ? "No runs for this preset yet. Open Presets to generate one." : "No captures yet. Open My Layouts to capture a chart.") + "</p>";
      return;
    }
    var today = new Date();
    var yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
    var previousDay = null;
    var html = "";
    recent.forEach(function (entry) {
      var at = time(entry.generatedAt);
      var date = at === null ? null : new Date(at);
      var key = date ? date.toDateString() : "Unknown date";
      var isToday = key === today.toDateString();
      var label = isToday ? "Today" : key === yesterday.toDateString() ? "Yesterday"
        : date ? date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : key;
      if (key !== previousDay) {
        if (previousDay !== null) html += "</div>";
        html += '<div class="aia-log-group"><div class="aia-log-group-title' + (isToday ? ' aia-log-group-title--today' : '') + '">' + esc(label) + '</div>';
        previousDay = key;
      }
      var clock = date ? date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }) : "Unknown time";
      html += '<div class="aia-log-item' + (isToday ? ' aia-log-item--today' : '') + '">' +
        verdictChip(entry.verdict, "aia-log-verdict") +
        '<span class="aia-log-symbol" title="' + esc(entry.label || entry.layoutId || "Layout") + '">' + esc(entry.label || entry.layoutId || "Layout") + '</span>' +
        (date ? '<time class="aia-log-time" datetime="' + date.toISOString() + '" title="' + esc(stamp(at)) + '">' + esc(clock) + '</time>'
          : '<span class="aia-log-time">Unknown time</span>') + '</div>';
    });
    layoutLogEl.innerHTML = html + "</div>";
  }

  // ── Trades ─────────────────────────────────────────────────
  // Active: Trade Journal entries marked taken and not yet graded.
  // Potential: journal signals not yet taken or skipped, plus saved layouts
  // whose latest read (within a week) is BUY or SELL.
  var activeEl = document.getElementById("ov2-trades-active");
  var potentialEl = document.getElementById("ov2-trades-potential");
  var activeCountEl = document.getElementById("ov2-trades-active-count");
  var potentialCountEl = document.getElementById("ov2-trades-potential-count");
  var POTENTIAL_READ_MAX_AGE = 7 * DAY_MS;
  var trades = { journal: null, error: null };

  function price(value) {
    if (typeof value !== "number" || !isFinite(value)) return null;
    var abs = Math.abs(value);
    // Below a cent, five significant digits: six decimals would flatten a
    // PEPE-sized trigger and stop onto the same number.
    var digits = abs >= 1000 ? 0 : abs >= 1 ? 2 : abs >= 0.01 || abs === 0 ? 6 : Math.min(16, 4 - Math.floor(Math.log10(abs)));
    return value.toLocaleString(undefined, { maximumFractionDigits: digits });
  }

  function sideChip(signal) {
    var tone = signal === "LONG" ? "buy" : "sell";
    return '<span class="aia-verdict aia-log-verdict aia-verdict--' + tone + '">' + esc(signal) + "</span>";
  }

  function journalRow(item) {
    var plan = item.plan || {};
    var levels = [
      ["Entry", price(plan.trigger) || price(item.price)],
      ["Stop", price(plan.invalidation)],
      ["Target", price(plan.target)],
    ].filter(function (pair) { return pair[1]; }).map(function (pair) {
      return "<span>" + pair[0] + " <b>" + esc(pair[1]) + "</b></span>";
    });
    if (typeof plan.riskReward === "number" && isFinite(plan.riskReward)) levels.push("<span><b>" + esc(plan.riskReward.toFixed(1)) + "R</b></span>");
    if (typeof item.setupScore === "number") levels.push("<span>Score <b>" + esc(String(Math.round(item.setupScore))) + "</b></span>");
    var at = time(item.loggedAt);
    var name = item.symbol + " " + (item.interval || "");
    return '<li><a class="ov2-trade" href="/decision.html" title="' + esc(name + (item.notes ? " · " + item.notes : "")) + '">' +
      sideChip(item.signal) +
      '<span class="ov2-trade-name">' + esc(name) + "</span>" +
      (at === null ? '<span class="ov2-trade-when"></span>' : '<time class="ov2-trade-when" datetime="' + new Date(at).toISOString() + '" title="' + esc(stamp(at)) + '">' + esc(ago(at)) + "</time>") +
      (levels.length ? '<span class="ov2-trade-levels">' + levels.join("") + "</span>" : "") +
      "</a></li>";
  }

  function layoutSetupRow(tile) {
    var at = tile.latest.at;
    return '<li><a class="ov2-trade" href="' + esc(tile.href) + '" title="' + esc(tile.label + " · " + stamp(at)) + '">' +
      verdictChip(tile.latest.verdict, "aia-log-verdict") +
      '<span class="ov2-trade-name">' + esc(tile.label) + "</span>" +
      '<time class="ov2-trade-when" datetime="' + new Date(at).toISOString() + '">' + esc(ago(at)) + "</time>" +
      '<span class="ov2-trade-levels"><span class="ov2-trade-src">Layout read</span></span>' +
      "</a></li>";
  }

  // One classification for the Generation Log lists and the status tiles.
  function tradeBuckets() {
    var open = (trades.journal || []).filter(function (item) { return item && !item.result; });
    var now = Date.now();
    return {
      active: open.filter(function (item) { return item.taken === true; }),
      pending: open.filter(function (item) { return item.taken !== true && item.taken !== false; }),
      setups: gen.layouts.entries ? layoutTiles().filter(function (tile) {
        return tile.latest && (tile.latest.verdict === "BUY" || tile.latest.verdict === "SELL") && now - tile.latest.at <= POTENTIAL_READ_MAX_AGE;
      }).sort(function (a, b) { return b.latest.at - a.latest.at; }) : [],
    };
  }

  function renderTrades() {
    if (!activeEl || !potentialEl) return;
    var journal = trades.journal;
    var buckets = tradeBuckets();
    var active = buckets.active;
    var pending = buckets.pending;
    var setups = buckets.setups;

    if (journal === null) {
      var msg = trades.error
        ? '<li class="ov2-note ov2-warn" role="status">Trade Journal unavailable (' + esc(trades.error) + "). Use Refresh all to retry.</li>"
        : '<li class="ov2-note" role="status">Loading trades…</li>';
      activeEl.innerHTML = msg;
      activeCountEl.textContent = "";
    } else {
      activeEl.innerHTML = active.length ? active.map(journalRow).join("")
        : '<li class="ov2-note" role="status">No active trades. Tick "taken" on a Journal entry to track it here.</li>';
      activeCountEl.textContent = active.length ? String(active.length) : "";
    }

    var rows = pending.map(journalRow).concat(setups.map(layoutSetupRow));
    var count = pending.length + setups.length;
    if (count) potentialEl.innerHTML = rows.join("");
    else if (journal === null && !trades.error) potentialEl.innerHTML = '<li class="ov2-note" role="status">Loading setups…</li>';
    else potentialEl.innerHTML = '<li class="ov2-note" role="status">No potential trades. Log a signal on Decision, or a layout read of BUY/SELL from the last 7 days shows here.</li>';
    potentialCountEl.textContent = count ? String(count) : "";
  }

  // ── Trade notes ────────────────────────────────────────────
  // Entries from the Trade notes page (/api/active-trade-shots): images
  // posted together are one entry. Listed under Potential trades, newest
  // first; notes marked TP / SL / liquidated are closed and left out.
  var notesEl = document.getElementById("ov2-trades-notes");
  var notesCountEl = document.getElementById("ov2-trades-notes-count");
  var NOTES_SHOWN = 12;
  var NOTE_OUTCOMES = { tp: "TP hit", sl: "SL hit", liquidated: "Liquidated" };
  var tradeNotes = { entries: null, error: null };

  function noteTag(label) {
    if (window.TickerLabel && typeof window.TickerLabel.extractTags === "function") {
      return window.TickerLabel.extractTags(label)[0] || "";
    }
    var match = /(^|\s)[$#]([A-Za-z0-9][A-Za-z0-9._-]{0,23})/.exec(label || "");
    return match ? match[2].toUpperCase() : "";
  }

  function noteEntries(items) {
    var byKey = {};
    var order = [];
    (items || []).forEach(function (item) {
      if (!item) return;
      var key = item.batch || item.id;
      if (!byKey[key]) { byKey[key] = []; order.push(key); }
      byKey[key].push(item);
    });
    return order.map(function (key) {
      var group = byKey[key].sort(function (a, b) { return (a.createdAt || 0) - (b.createdAt || 0); });
      var first = group[0];
      var label = first.label || "";
      return {
        tag: noteTag(label), label: label, timeframe: first.timeframe || "",
        outcome: NOTE_OUTCOMES[first.outcome] ? first.outcome : "",
        createdAt: first.createdAt, images: group.length,
      };
    }).sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
  }

  /** First line of the write-up, without the ticker or Markdown marks. */
  function noteSnippet(entry) {
    var text = entry.label;
    if (entry.tag) {
      var re = new RegExp("(^|\\s)[$#]" + entry.tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?=\\s|$)", "i");
      text = text.replace(re, " ");
    }
    var line = text.split("\n").map(function (l) { return l.replace(/^[#>*\-\s|]+/, "").replace(/[*_`|]+/g, "").trim(); })
      .filter(Boolean)[0] || "";
    return line.length > 120 ? line.slice(0, 117) + "…" : line;
  }

  function noteRow(entry) {
    var at = time(entry.createdAt);
    var name = (entry.tag ? "$" + entry.tag : "No ticker") + (entry.timeframe ? " " + entry.timeframe : "");
    var snippet = noteSnippet(entry);
    return '<li><a class="ov2-trade" href="/trade-notes.html" title="' + esc(name + (snippet ? " · " + snippet : "")) + '">' +
      '<span class="ov2-note-chip">Note</span>' +
      '<span class="ov2-trade-name">' + esc(name) + "</span>" +
      (at === null ? '<span class="ov2-trade-when"></span>' : '<time class="ov2-trade-when" datetime="' + new Date(at).toISOString() + '" title="' + esc(stamp(at)) + '">' + esc(ago(at)) + "</time>") +
      '<span class="ov2-trade-levels">' + (snippet ? '<span class="ov2-trade-snippet">' + esc(snippet) + "</span>" : "") +
        '<span class="ov2-trade-src">' + esc(entry.images + (entry.images === 1 ? " chart" : " charts")) + "</span></span>" +
      "</a></li>";
  }

  function renderNotes() {
    if (!notesEl) return;
    if (tradeNotes.entries === null) {
      notesEl.innerHTML = tradeNotes.error
        ? '<li class="ov2-note ov2-warn" role="status">Trade notes unavailable (' + esc(tradeNotes.error) + "). Use Refresh all to retry.</li>"
        : '<li class="ov2-note" role="status">Loading trade notes…</li>';
      notesCountEl.textContent = "";
      return;
    }
    var open = tradeNotes.entries.filter(function (entry) { return !entry.outcome; });
    notesEl.innerHTML = open.length
      ? open.slice(0, NOTES_SHOWN).map(noteRow).join("") +
        (open.length > NOTES_SHOWN ? '<li class="ov2-note"><a href="/trade-notes.html">' + esc((open.length - NOTES_SHOWN) + " more on Trade notes") + "</a></li>" : "")
      : '<li class="ov2-note" role="status">No open trade notes. Post one on Trade notes and it shows here until you mark it TP / SL.</li>';
    notesCountEl.textContent = open.length ? String(open.length) : "";
  }

  function loadTradeNotes() {
    return getJson("/api/active-trade-shots").then(function (data) {
      tradeNotes.entries = noteEntries(Array.isArray(data.items) ? data.items : []);
      tradeNotes.error = null;
      renderNotes();
    }, function (err) {
      tradeNotes.entries = null;
      tradeNotes.error = err.message;
      renderNotes();
    });
  }

  function loadTrades() {
    return getJson("/api/decision/journal").then(function (data) {
      trades.journal = data.items || [];
      trades.error = null;
      renderTrades();
    }, function (err) {
      trades.journal = null;
      trades.error = err.message;
      renderTrades();
    });
  }

  // ── Market Matrix ──────────────────────────────────────────
  var matrixEl = document.getElementById("ov2-matrix");
  var matrixMetaEl = document.getElementById("ov2-matrix-meta");
  var MATRIX_DEFAULTS = [
    { symbol: "NQ", tf: "1h" }, { symbol: "DXY", tf: "1h" }, { symbol: "BTC", tf: "1h" }, { symbol: "USDT.D", tf: "1h" },
  ];

  // Matches the Market Matrix page's DEFAULTS_VERSION / LEGACY_DEFAULTS: a
  // workspace saved before TOTAL → NQ that still shows TOTAL top-left gets NQ.
  var MATRIX_DEFAULTS_VERSION = 2;
  var MATRIX_LEGACY_DEFAULTS = { 0: "TOTAL" };

  // Same panels as the Market Matrix page: its saved workspace when there is
  // one in this browser, the page defaults otherwise. The server rejects an
  // unknown symbol or timeframe, and that panel says so.
  function matrixPanels() {
    var saved = null;
    try { saved = JSON.parse(localStorage.getItem("marketMatrixWorkspace.v1") || "null"); } catch (e) { saved = null; }
    var outdated = !!saved && saved.defaultsVersion !== MATRIX_DEFAULTS_VERSION;
    return MATRIX_DEFAULTS.map(function (def, i) {
      var p = saved && Array.isArray(saved.panels) ? saved.panels[i] || {} : {};
      var keep = typeof p.symbol === "string" && p.symbol && !(outdated && MATRIX_LEGACY_DEFAULTS[i] === p.symbol);
      return {
        symbol: keep ? p.symbol : def.symbol,
        tf: typeof p.tf === "string" && p.tf ? p.tf : def.tf,
      };
    });
  }

  function compactUsd(value) {
    var abs = Math.abs(value);
    if (abs >= 1e12) return "$" + (value / 1e12).toFixed(3) + "T";
    if (abs >= 1e9) return "$" + (value / 1e9).toFixed(2) + "B";
    if (abs >= 1e6) return "$" + (value / 1e6).toFixed(2) + "M";
    return "$" + Math.round(value).toLocaleString();
  }

  function formatValue(value, format) {
    if (typeof value !== "number" || !isFinite(value)) return "—";
    if (format === "usd-compact") return compactUsd(value);
    if (format === "percent") return value.toFixed(3) + "%";
    var abs = Math.abs(value);
    var digits = abs >= 1000 ? 2 : abs >= 1 ? 3 : 5;
    return value.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  }

  function sparkline(candles) {
    var closes = candles.slice(-96).map(function (c) { return c.close; }).filter(function (v) { return typeof v === "number" && isFinite(v); });
    if (closes.length < 2) return "";
    var min = Math.min.apply(null, closes), max = Math.max.apply(null, closes);
    var span = max - min || 1;
    var w = 200, h = 56;
    var points = closes.map(function (v, i) {
      return (i / (closes.length - 1) * w).toFixed(1) + "," + (h - 3 - (v - min) / span * (h - 6)).toFixed(1);
    }).join(" ");
    var tone = closes[closes.length - 1] >= closes[0] ? "ov2-spark-up" : "ov2-spark-down";
    return '<svg class="ov2-spark ' + tone + '" viewBox="0 0 ' + w + " " + h + '" preserveAspectRatio="none" aria-hidden="true">' +
      '<polyline points="' + points + '" fill="none" stroke="currentColor" stroke-width="1.6" vector-effect="non-scaling-stroke" /></svg>';
  }

  // Same TradingView link as the Market Matrix page's ↗: the panel's
  // concept on TradingView at the panel's timeframe. Link-out only.
  var TV_INTERVALS = { "5m": "5", "15m": "15", "30m": "30", "1h": "60", "4h": "240", "1D": "D", "1W": "W" };

  function matrixTicker(panel, data) {
    var label = data && data.symbol ? data.symbol.label : panel.symbol;
    var tv = data && data.symbol && data.symbol.tvSymbol;
    if (!tv) return "<strong>" + esc(label) + "</strong>";
    var href = "https://www.tradingview.com/chart/?symbol=" + encodeURIComponent(tv) +
      "&interval=" + encodeURIComponent(TV_INTERVALS[panel.tf] || "60");
    return '<a class="ov2-mm-tv" href="' + esc(href) + '" target="_blank" rel="noopener noreferrer" title="Open ' + esc(tv) +
      ' on TradingView" aria-label="Open ' + esc(label) + ' on TradingView"><strong>' + esc(label) +
      '</strong><span aria-hidden="true">&#8599;</span></a>';
  }

  function matrixPanel(panel, data, err) {
    var head = '<div class="ov2-mm-head">' + matrixTicker(panel, data) + "<span>" +
      esc(data ? data.timeframeLabel : panel.tf) + "</span></div>";
    if (err || !data || !data.available) {
      return '<div class="ov2-mm-panel">' + head + '<p class="ov2-mm-empty ov2-warn">' +
        esc(err ? err.message : (data && data.error) || "Unavailable") + "</p></div>";
    }
    var change = data.changePct;
    var changeTxt = typeof change === "number" && isFinite(change) ? (change > 0 ? "+" : "") + change.toFixed(2) + "%" : "—";
    var tone = !(typeof change === "number") || change === 0 ? "ov2-flat" : change > 0 ? "ov2-bull" : "ov2-bear";
    return '<div class="ov2-mm-panel" title="' + esc(data.symbol.name + " · " + data.source.label) + '">' + head +
      '<div class="ov2-mm-value"><strong>' + esc(formatValue(data.value, data.symbol.format)) + '</strong><span class="' + tone + '">' +
      esc(changeTxt) + "</span></div>" + sparkline(data.candles || []) + "</div>";
  }

  function loadMatrix() {
    var panels = matrixPanels();
    return Promise.all(panels.map(function (panel) {
      return getJson("/api/market-matrix/chart?symbol=" + encodeURIComponent(panel.symbol) + "&tf=" + encodeURIComponent(panel.tf))
        .then(function (data) { return matrixPanel(panel, data, null); }, function (err) { return matrixPanel(panel, null, err); });
    })).then(function (html) {
      matrixEl.innerHTML = html.join("");
      matrixMetaEl.textContent = "Received " + new Date().toLocaleTimeString();
    });
  }

  // ── Lifecycle ──────────────────────────────────────────────
  function loadAll() {
    loadDesks();
    var cycle = { journal: loadTrades(), notes: loadTradeNotes() };
    cycle.layouts = new Promise(function (resolve) { cycle.layoutsSettled = function () { resolve(); }; });
    SYSTEMS.forEach(function (sys) { loadSystem(sys, cycle); });
    loadMatrix();
  }

  document.getElementById("ov2-refresh").addEventListener("click", loadAll);
  loadAll();
  // Ages tick without refetching; data reloads every five minutes while visible.
  setInterval(renderDesks, 60 * 1000);
  setInterval(function () { if (!document.hidden) loadAll(); }, 5 * 60 * 1000);
})();
