/*
 * Following: the "Following" tab of Manage Accounts on X Intelligence
 * (mounted by x-accounts-admin.js). Two views of one scan of the accounts a
 * handle follows: "Inactive" (silent for N days or never posted) and
 * "By followers" (every follow ranked by follower count, fewest first).
 *
 * Scans the accounts a handle follows once (GET /api/x/following, admin-gated
 * because it spends X API credits) and then filters entirely in the browser:
 * changing the inactivity window, sorting or exporting never calls X again.
 * The last scan is kept for the page's lifetime, so closing and reopening the
 * dialog shows it again without another request.
 *
 *   XFollowing.mount(container) -> { destroy() }
 */
(function (root, factory) {
  "use strict";
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.XFollowing = api;
})(typeof window !== "undefined" ? window : null, function () {
  "use strict";

  var HANDLE_KEY = "xFollowingHandle";
  var DAYS_KEY = "xFollowingDays";
  var NEVER_KEY = "xFollowingNever";
  var VIEW_KEY = "xFollowingView";
  var VIEW_INACTIVE = "inactive";
  var VIEW_FOLLOWERS = "followers";
  var DEFAULT_SORTS = {
    inactive: { key: "silent", dir: "desc" },
    // Smallest accounts first: the point of the ranking is spotting them.
    followers: { key: "followers", dir: "asc" },
  };
  var DAY_MS = 24 * 60 * 60 * 1000;
  // X launched in 2006, so twenty years covers every possible silence.
  var MAX_DAYS = 7300;
  var HANDLE_PATTERN = /^[A-Za-z0-9_]{1,15}$/;
  var PRESETS = [
    { days: 30, label: "30d" },
    { days: 90, label: "90d" },
    { days: 180, label: "6m" },
    { days: 365, label: "1y" },
    { days: 730, label: "2y" },
    { days: 1095, label: "3y" },
    { days: 1825, label: "5y" },
  ];

  // Survives the dialog closing; reset only by a new scan.
  var state = {
    scan: null,
    view: VIEW_INACTIVE,
    sorts: { inactive: DEFAULT_SORTS.inactive, followers: DEFAULT_SORTS.followers },
  };

  function store(key, value) {
    try { localStorage.setItem(key, value); } catch (e) { /* private mode */ }
  }
  function load(key) {
    try { return localStorage.getItem(key) || ""; } catch (e) { return ""; }
  }

  function clampDays(value) {
    var days = Math.floor(Number(value));
    return days >= 1 ? Math.min(days, MAX_DAYS) : 90;
  }

  function daysSilent(row, now) {
    return row.lastPostAt ? Math.floor((now - Date.parse(row.lastPostAt)) / DAY_MS) : null;
  }

  function sortValue(row, key) {
    if (key === "handle") return row.handle.toLowerCase();
    if (key === "followers") return row.followers == null ? -1 : row.followers;
    // Never posted sorts as the longest silence.
    return row.silent === null ? Infinity : row.silent;
  }

  function sortRows(rows, sort) {
    var dir = sort.dir === "asc" ? 1 : -1;
    return rows.sort(function (a, b) {
      var av = sortValue(a, sort.key), bv = sortValue(b, sort.key);
      if (av < bv) return -1 * dir;
      if (av > bv) return 1 * dir;
      return a.handle.localeCompare(b.handle);
    });
  }

  function withSilence(follows, now) {
    return (follows || []).map(function (row) { return Object.assign({ silent: daysSilent(row, now) }, row); });
  }

  /** Every followed account, ranked by follower count (fewest first by default). */
  function rankedRows(follows, options) {
    var opts = options || {};
    return sortRows(withSilence(follows, opts.now || Date.now()), opts.sort || DEFAULT_SORTS.followers);
  }

  /** Median and small-account counts for the ranking summary. */
  function followerStats(follows) {
    var counts = (follows || [])
      .map(function (row) { return row.followers; })
      .filter(function (n) { return typeof n === "number"; })
      .sort(function (a, b) { return a - b; });
    if (!counts.length) return { median: null, under1k: 0, under100: 0 };
    var mid = Math.floor(counts.length / 2);
    return {
      median: counts.length % 2 ? counts[mid] : Math.round((counts[mid - 1] + counts[mid]) / 2),
      under1k: counts.filter(function (n) { return n < 1000; }).length,
      under100: counts.filter(function (n) { return n < 100; }).length,
    };
  }

  /** Accounts silent for at least `minDays` (plus never-posted if asked), sorted. */
  function inactiveRows(follows, options) {
    var opts = options || {};
    var now = opts.now || Date.now();
    var minDays = clampDays(opts.minDays);
    var rows = withSilence(follows, now).filter(function (row) {
      return row.silent === null ? Boolean(opts.includeNever) : row.silent >= minDays;
    });
    return sortRows(rows, opts.sort || DEFAULT_SORTS.inactive);
  }

  function formatNumber(value) {
    if (value == null) return "—";
    if (value >= 1e6) return (value / 1e6).toFixed(1).replace(/\.0$/, "") + "M";
    if (value >= 1e4) return Math.round(value / 1e3) + "K";
    return value.toLocaleString();
  }

  /** "730" reads as "2 years", "90" as "90 days". */
  function windowLabel(days) {
    if (days >= 365 && days % 365 === 0) {
      var years = days / 365;
      return years + (years === 1 ? " year" : " years");
    }
    return days + (days === 1 ? " day" : " days");
  }

  function silentLabel(row) {
    if (row.silent === null) return "Never posted";
    if (row.silent >= 730) return Math.floor(row.silent / 365) + " years";
    if (row.silent >= 60) return Math.floor(row.silent / 30) + " months";
    if (row.silent === 0) return "Today";
    return row.silent + (row.silent === 1 ? " day" : " days");
  }

  function silentClass(row) {
    if (row.silent === null || row.silent >= 365) return "x-following-silent--old";
    if (row.silent >= 180) return "x-following-silent--warn";
    return "";
  }

  function csvCell(value) {
    var text = value == null ? "" : String(value);
    // Guard against spreadsheet formula injection from display names.
    if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
    return /[",\n\r]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
  }

  function toCsv(rows) {
    var lines = [["handle", "name", "last_post_date", "days_silent", "followers", "protected", "profile_url"].join(",")];
    rows.forEach(function (row) {
      lines.push([
        row.handle, row.name, row.lastPostAt ? row.lastPostAt.slice(0, 10) : "never",
        row.silent === null ? "" : row.silent, row.followers, row.protected ? "yes" : "no",
        "https://x.com/" + row.handle,
      ].map(csvCell).join(","));
    });
    return lines.join("\n");
  }

  function mount(container) {
    var UI = window.MarketUI;
    var esc = UI.escapeHtml;
    var busy = false;

    container.classList.add("x-following");
    container.innerHTML =
      '<p class="x-following-intro">' +
        "Scanning uses X API credits (about one request per 1,000 follows); results are cached for 6 hours.</p>" +
      '<form class="x-following-controls" autocomplete="off">' +
        '<div class="x-following-row">' +
          '<input type="text" class="manage-input x-following-handle" placeholder="Your X handle, e.g. @you" ' +
            'aria-label="Your X handle" spellcheck="false" maxlength="16" />' +
          '<button type="submit" class="manage-add x-following-scan">Scan</button>' +
        "</div>" +
        '<div class="x-following-views" role="group" aria-label="View">' +
          '<button type="button" data-view="inactive" aria-pressed="true">Inactive</button>' +
          '<button type="button" data-view="followers" aria-pressed="false">By followers</button>' +
        "</div>" +
        '<div class="x-following-filters">' +
        '<div class="x-following-row x-following-row--filters">' +
          '<label class="x-following-days"><span>Silent</span>' +
            '<input type="number" class="manage-input" min="1" max="' + MAX_DAYS + '" step="1" aria-label="Minimum days silent" />' +
            "<span>days+</span></label>" +
          '<div class="x-following-presets" role="group" aria-label="Preset inactivity windows">' +
            PRESETS.map(function (p) {
              return '<button type="button" data-days="' + p.days + '" aria-pressed="false">' + p.label + "</button>";
            }).join("") +
          "</div>" +
        "</div>" +
        '<label class="x-following-check"><input type="checkbox" class="x-following-never" /> Include accounts that never posted</label>' +
        "</div>" +
      "</form>" +
      '<div class="manage-status x-following-status" role="status"></div>' +
      '<div class="manage-list-bar x-following-bar" hidden>' +
        '<button type="button" class="manage-copy x-following-rescan" title="Fetch again from X (uses API credits)">Rescan</button>' +
        '<button type="button" class="manage-copy x-following-export">Export CSV</button>' +
      "</div>" +
      '<div class="x-following-results"></div>';

    function q(selector) { return container.querySelector(selector); }
    var form = q(".x-following-controls");
    var handleInput = q(".x-following-handle");
    var daysInput = q(".x-following-days input");
    var presets = q(".x-following-presets");
    var neverInput = q(".x-following-never");
    var views = q(".x-following-views");
    var filters = q(".x-following-filters");
    var scanButton = q(".x-following-scan");
    var bar = q(".x-following-bar");
    var rescanButton = q(".x-following-rescan");
    var exportButton = q(".x-following-export");
    var statusEl = q(".x-following-status");
    var resultsEl = q(".x-following-results");

    handleInput.value = load(HANDLE_KEY) ? "@" + load(HANDLE_KEY) : "";
    daysInput.value = String(clampDays(load(DAYS_KEY) || 90));
    neverInput.checked = load(NEVER_KEY) !== "0";
    if (load(VIEW_KEY) === VIEW_FOLLOWERS) state.view = VIEW_FOLLOWERS;

    function currentDays() { return clampDays(daysInput.value); }

    function syncPresets() {
      var days = String(currentDays());
      presets.querySelectorAll("button").forEach(function (button) {
        button.setAttribute("aria-pressed", String(button.dataset.days === days));
      });
    }

    function header(key, label, extraClass) {
      var sort = state.sorts[state.view];
      var ariaSort = sort.key === key ? (sort.dir === "asc" ? "ascending" : "descending") : "none";
      return '<th scope="col" class="' + (extraClass || "") + '" aria-sort="' + ariaSort + '">' +
        '<button type="button" data-sort="' + key + '">' + esc(label) + "</button></th>";
    }

    function currentRows() {
      if (!state.scan) return [];
      var sort = state.sorts[state.view];
      return state.view === VIEW_FOLLOWERS
        ? rankedRows(state.scan.follows, { sort: sort })
        : inactiveRows(state.scan.follows, { minDays: currentDays(), includeNever: neverInput.checked, sort: sort });
    }

    function syncView() {
      var ranking = state.view === VIEW_FOLLOWERS;
      filters.hidden = ranking;
      views.querySelectorAll("button").forEach(function (button) {
        button.setAttribute("aria-pressed", String(button.dataset.view === state.view));
      });
    }

    function render() {
      syncPresets();
      syncView();
      var scan = state.scan;
      if (!scan) {
        bar.hidden = true;
        resultsEl.innerHTML = UI.emptyState("No scan yet", "Enter your handle and press Scan.");
        return;
      }
      var rows = currentRows();
      var days = currentDays();
      var ranking = state.view === VIEW_FOLLOWERS;
      var pct = scan.scannedCount ? Math.round((rows.length / scan.scannedCount) * 100) : 0;
      var scanned = " @" + esc(scan.handle) + ", scanned " + esc(new Date(scan.fetchedAt).toLocaleString()) +
        (scan.cached ? " (cached)" : "") + ".";

      var summary;
      if (ranking) {
        var stats = followerStats(scan.follows);
        var sort = state.sorts.followers;
        summary =
          "<strong>" + rows.length.toLocaleString() + "</strong> follows ranked by " +
          (sort.key === "followers" ? "followers, " + (sort.dir === "asc" ? "fewest" : "most") + " first" : "your chosen column") +
          ". Median " + esc(formatNumber(stats.median)) + " followers; " +
          stats.under1k.toLocaleString() + " under 1K, " + stats.under100.toLocaleString() + " under 100." + scanned;
      } else {
        summary =
          "<strong>" + rows.length.toLocaleString() + "</strong> of " + scan.scannedCount.toLocaleString() +
          " follows (" + pct + "%) silent " + windowLabel(days) + "+" + (neverInput.checked ? " or never posted" : "") +
          "." + scanned;
      }
      if (scan.truncated) {
        summary += ' <span class="is-warn">Only the first ' + scan.scannedCount.toLocaleString() + " of " +
          Number(scan.followingCount).toLocaleString() + " follows were scanned.</span>";
      }
      statusEl.className = "manage-status x-following-status";
      statusEl.innerHTML = summary;
      bar.hidden = false;
      exportButton.disabled = rows.length === 0;

      if (!rows.length && ranking) {
        resultsEl.innerHTML = UI.emptyState("No follows found", "@" + scan.handle + " doesn't follow any accounts X returned.");
        return;
      }
      if (!rows.length) {
        resultsEl.innerHTML = UI.emptyState(
          "Everyone you follow is active",
          "No account has been silent for " + windowLabel(days) + " or more. Try a shorter window."
        );
        return;
      }

      var body = rows.map(function (row, index) {
        var url = "https://x.com/" + encodeURIComponent(row.handle);
        return "<tr>" +
          (ranking ? '<td class="num x-following-rank">' + (index + 1) + "</td>" : "") +
          '<td><a href="' + url + '" target="_blank" rel="noopener">@' + esc(row.handle) + "</a>" +
            (row.protected ? '<span class="x-following-tag">protected</span>' : "") +
            '<span class="x-following-sub">' + esc(row.name) + "</span></td>" +
          '<td class="num ' + silentClass(row) + '">' + esc(silentLabel(row)) +
            '<span class="x-following-sub">' + (row.lastPostAt ? esc(row.lastPostAt.slice(0, 10)) : "&nbsp;") + "</span></td>" +
          '<td class="num">' + esc(formatNumber(row.followers)) + "</td>" +
          "</tr>";
      }).join("");

      resultsEl.innerHTML =
        '<div class="x-following-table-wrap"><table class="x-following-table">' +
        "<thead><tr>" + (ranking ? '<th scope="col" class="num">#</th>' : "") +
        header("handle", "Account") + header("silent", ranking ? "Last post" : "Silent for", "num") +
        header("followers", "Followers", "num") + "</tr></thead><tbody>" + body + "</tbody></table></div>";
    }

    function setBusy(value) {
      busy = value;
      scanButton.disabled = value;
      rescanButton.disabled = value;
      scanButton.textContent = value ? "Scanning…" : "Scan";
    }

    function say(message, tone) {
      statusEl.textContent = message;
      statusEl.className = "manage-status x-following-status" + (tone ? " is-" + tone : "");
    }

    function runScan(refresh) {
      if (busy) return;
      var handle = handleInput.value.trim().replace(/^@+/, "");
      if (!HANDLE_PATTERN.test(handle)) {
        say("Enter your X handle (letters, numbers or underscores, up to 15).", "error");
        handleInput.focus();
        return;
      }
      store(HANDLE_KEY, handle);
      setBusy(true);
      say("Scanning the accounts @" + handle + " follows…");
      bar.hidden = true;
      resultsEl.innerHTML = UI.skeletonCard(4);

      var url = "/api/x/following?handle=" + encodeURIComponent(handle) + (refresh ? "&refresh=1" : "");
      window.AdminKey.fetchOrSession(url)
        .then(function (res) {
          return res.json().catch(function () { return {}; }).then(function (body) {
            if (!res.ok) throw new Error(body.error || "Scan failed (HTTP " + res.status + ")");
            return body;
          });
        })
        .then(function (body) {
          state.scan = body;
          render();
        })
        .catch(function (err) {
          state.scan = null;
          say("");
          bar.hidden = true;
          resultsEl.innerHTML = UI.errorState("Couldn’t scan follows", err.message);
        })
        .then(function () { setBusy(false); });
    }

    function exportCsv() {
      var rows = currentRows();
      if (!rows.length) return;
      var blob = new Blob([toCsv(rows)], { type: "text/csv" });
      var link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = state.view === VIEW_FOLLOWERS
        ? "following-by-followers-" + state.scan.handle + ".csv"
        : "inactive-follows-" + state.scan.handle + "-" + currentDays() + "d.csv";
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(function () { URL.revokeObjectURL(link.href); }, 1000);
    }

    form.addEventListener("submit", function (event) {
      event.preventDefault();
      runScan(false);
    });
    rescanButton.addEventListener("click", function () { runScan(true); });
    exportButton.addEventListener("click", exportCsv);
    daysInput.addEventListener("input", function () {
      store(DAYS_KEY, String(currentDays()));
      render();
    });
    presets.addEventListener("click", function (event) {
      var button = event.target.closest("button[data-days]");
      if (!button) return;
      daysInput.value = button.dataset.days;
      store(DAYS_KEY, button.dataset.days);
      render();
    });
    neverInput.addEventListener("change", function () {
      store(NEVER_KEY, neverInput.checked ? "1" : "0");
      render();
    });
    resultsEl.addEventListener("click", function (event) {
      var button = event.target.closest("button[data-sort]");
      if (!button) return;
      var key = button.dataset.sort;
      var sort = state.sorts[state.view];
      state.sorts[state.view] = sort.key === key
        ? { key: key, dir: sort.dir === "asc" ? "desc" : "asc" }
        : { key: key, dir: key === "handle" || (key === "followers" && state.view === VIEW_FOLLOWERS) ? "asc" : "desc" };
      render();
    });
    views.addEventListener("click", function (event) {
      var button = event.target.closest("button[data-view]");
      if (!button || button.dataset.view === state.view) return;
      state.view = button.dataset.view === VIEW_FOLLOWERS ? VIEW_FOLLOWERS : VIEW_INACTIVE;
      store(VIEW_KEY, state.view);
      render();
    });

    render();
    return {
      focus: function () { (handleInput.value ? scanButton : handleInput).focus(); },
      destroy: function () { container.innerHTML = ""; },
    };
  }

  return {
    mount: mount,
    windowLabel: windowLabel,
    inactiveRows: inactiveRows,
    rankedRows: rankedRows,
    followerStats: followerStats,
    toCsv: toCsv,
    csvCell: csvCell,
  };
});
