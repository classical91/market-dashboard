/*
 * Inactive follows (X Intelligence).
 *
 * Scans the accounts a handle follows once (GET /api/x/following, admin-gated
 * because it spends X API credits) and then filters entirely in the browser:
 * changing the inactivity window, sorting or exporting never calls X again.
 */
(function () {
  "use strict";

  var root = document.getElementById("xFollowing");
  if (!root) return;

  var HANDLE_KEY = "xFollowingHandle";
  var DAYS_KEY = "xFollowingDays";
  var DAY_MS = 24 * 60 * 60 * 1000;

  var form = document.getElementById("xFollowingForm");
  var handleInput = document.getElementById("xFollowingHandle");
  var daysInput = document.getElementById("xFollowingDays");
  var presets = document.getElementById("xFollowingPresets");
  var neverInput = document.getElementById("xFollowingNever");
  var scanButton = document.getElementById("xFollowingScan");
  var refreshButton = document.getElementById("xFollowingRefresh");
  var exportButton = document.getElementById("xFollowingExport");
  var statusEl = document.getElementById("xFollowingStatus");
  var resultsEl = document.getElementById("xFollowingResults");

  var UI = window.MarketUI;
  var esc = UI.escapeHtml;
  var scan = null;
  var sort = { key: "silent", dir: "desc" };
  var busy = false;

  function store(key, value) {
    try { localStorage.setItem(key, value); } catch (e) { /* private mode */ }
  }
  function load(key) {
    try { return localStorage.getItem(key) || ""; } catch (e) { return ""; }
  }

  handleInput.value = load(HANDLE_KEY);
  var savedDays = Number(load(DAYS_KEY));
  if (savedDays >= 1) daysInput.value = String(savedDays);
  syncPresets();

  function currentDays() {
    var days = Math.floor(Number(daysInput.value));
    return days >= 1 ? Math.min(days, 3650) : 90;
  }

  function syncPresets() {
    var days = String(currentDays());
    presets.querySelectorAll("button").forEach(function (button) {
      button.setAttribute("aria-pressed", String(button.dataset.days === days));
    });
  }

  function daysSilent(row, now) {
    return row.lastPostAt ? Math.floor((now - Date.parse(row.lastPostAt)) / DAY_MS) : null;
  }

  function inactiveRows() {
    if (!scan) return [];
    var now = Date.now();
    var minDays = currentDays();
    var includeNever = neverInput.checked;
    var rows = scan.follows
      .map(function (row) { return Object.assign({ silent: daysSilent(row, now) }, row); })
      .filter(function (row) { return row.silent === null ? includeNever : row.silent >= minDays; });

    var dir = sort.dir === "asc" ? 1 : -1;
    rows.sort(function (a, b) {
      var av = sortValue(a), bv = sortValue(b);
      if (av < bv) return -1 * dir;
      if (av > bv) return 1 * dir;
      return a.handle.localeCompare(b.handle);
    });
    return rows;
  }

  function sortValue(row) {
    if (sort.key === "handle") return row.handle.toLowerCase();
    if (sort.key === "followers") return row.followers == null ? -1 : row.followers;
    // Never posted sorts as the longest silence.
    return row.silent === null ? Infinity : row.silent;
  }

  function formatNumber(value) {
    if (value == null) return "—";
    if (value >= 1e6) return (value / 1e6).toFixed(1).replace(/\.0$/, "") + "M";
    if (value >= 1e4) return Math.round(value / 1e3) + "K";
    return value.toLocaleString();
  }

  function silentLabel(row) {
    if (row.silent === null) return "Never posted";
    if (row.silent >= 730) return Math.floor(row.silent / 365) + " years";
    if (row.silent >= 60) return Math.floor(row.silent / 30) + " months";
    return row.silent + " days";
  }

  function silentClass(row) {
    if (row.silent === null || row.silent >= 365) return "x-following-silent--old";
    if (row.silent >= 180) return "x-following-silent--warn";
    return "";
  }

  function header(key, label, extraClass) {
    var ariaSort = sort.key === key ? (sort.dir === "asc" ? "ascending" : "descending") : "none";
    return '<th scope="col" class="' + (extraClass || "") + '" aria-sort="' + ariaSort + '">' +
      '<button type="button" data-sort="' + key + '">' + esc(label) + "</button></th>";
  }

  function render() {
    if (!scan) return;
    var rows = inactiveRows();
    var days = currentDays();
    var pct = scan.scannedCount ? Math.round((rows.length / scan.scannedCount) * 100) : 0;

    var parts = [
      "<strong>" + rows.length.toLocaleString() + "</strong> of " + scan.scannedCount.toLocaleString() +
        " follows (" + pct + "%) silent for " + days + "+ days" + (neverInput.checked ? " or never posted" : ""),
      "@" + esc(scan.handle) + " · scanned " + esc(new Date(scan.fetchedAt).toLocaleString()) +
        (scan.cached ? " (cached)" : ""),
    ];
    if (scan.truncated) {
      parts.push('<span class="is-warn">Only the first ' + scan.scannedCount.toLocaleString() + " of " +
        Number(scan.followingCount).toLocaleString() + " follows were scanned.</span>");
    }
    statusEl.innerHTML = parts.join(" · ");
    exportButton.hidden = rows.length === 0;
    refreshButton.hidden = false;

    if (!rows.length) {
      resultsEl.innerHTML = UI.emptyState(
        "Everyone you follow is active",
        "No account has been silent for " + days + " days or more. Try a shorter window."
      );
      return;
    }

    var body = rows.map(function (row) {
      var url = "https://x.com/" + encodeURIComponent(row.handle);
      return "<tr>" +
        '<td><a href="' + url + '" target="_blank" rel="noopener">@' + esc(row.handle) + "</a>" +
          (row.protected ? '<span class="x-following-tag">protected</span>' : "") +
          '<span class="x-following-name">' + esc(row.name) + "</span></td>" +
        "<td>" + (row.lastPostAt ? esc(row.lastPostAt.slice(0, 10)) : "—") + "</td>" +
        '<td class="num ' + silentClass(row) + '">' + esc(silentLabel(row)) + "</td>" +
        '<td class="num col-followers">' + esc(formatNumber(row.followers)) + "</td>" +
        "</tr>";
    }).join("");

    resultsEl.innerHTML =
      '<div class="x-following-table-wrap"><table class="x-following-table">' +
      "<thead><tr>" + header("handle", "Account") + '<th scope="col">Last post</th>' +
      header("silent", "Silent for", "num") + header("followers", "Followers", "num col-followers") +
      "</tr></thead><tbody>" + body + "</tbody></table></div>";
  }

  function setBusy(value) {
    busy = value;
    scanButton.disabled = value;
    refreshButton.disabled = value;
    scanButton.textContent = value ? "Scanning…" : "Scan";
  }

  function runScan(refresh) {
    if (busy) return;
    var handle = handleInput.value.trim().replace(/^@+/, "");
    if (!/^[A-Za-z0-9_]{1,15}$/.test(handle)) {
      statusEl.textContent = "Enter a valid X handle (letters, numbers, underscore; up to 15 characters).";
      handleInput.focus();
      return;
    }
    store(HANDLE_KEY, handle);
    setBusy(true);
    statusEl.textContent = "Scanning the accounts @" + handle + " follows…";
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
        scan = body;
        render();
      })
      .catch(function (err) {
        scan = null;
        statusEl.textContent = "";
        exportButton.hidden = true;
        resultsEl.innerHTML = UI.errorState("Couldn’t scan follows", err.message);
      })
      .then(function () { setBusy(false); });
  }

  function csvCell(value) {
    var text = value == null ? "" : String(value);
    // Guard against spreadsheet formula injection from display names.
    if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
    return /[",\n\r]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
  }

  function exportCsv() {
    var rows = inactiveRows();
    if (!rows.length) return;
    var lines = [["handle", "name", "last_post_date", "days_silent", "followers", "protected", "profile_url"].join(",")];
    rows.forEach(function (row) {
      lines.push([
        "@" + row.handle, row.name, row.lastPostAt ? row.lastPostAt.slice(0, 10) : "never",
        row.silent === null ? "" : row.silent, row.followers, row.protected ? "yes" : "no",
        "https://x.com/" + row.handle,
      ].map(csvCell).join(","));
    });
    var blob = new Blob([lines.join("\n")], { type: "text/csv" });
    var link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "inactive-follows-" + scan.handle + "-" + currentDays() + "d.csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(function () { URL.revokeObjectURL(link.href); }, 1000);
  }

  form.addEventListener("submit", function (event) {
    event.preventDefault();
    runScan(false);
  });
  refreshButton.addEventListener("click", function () { runScan(true); });
  exportButton.addEventListener("click", exportCsv);

  daysInput.addEventListener("input", function () {
    syncPresets();
    store(DAYS_KEY, String(currentDays()));
    render();
  });
  presets.addEventListener("click", function (event) {
    var button = event.target.closest("button[data-days]");
    if (!button) return;
    daysInput.value = button.dataset.days;
    syncPresets();
    store(DAYS_KEY, button.dataset.days);
    render();
  });
  neverInput.addEventListener("change", render);

  resultsEl.addEventListener("click", function (event) {
    var button = event.target.closest("button[data-sort]");
    if (!button) return;
    var key = button.dataset.sort;
    sort = sort.key === key
      ? { key: key, dir: sort.dir === "asc" ? "desc" : "asc" }
      : { key: key, dir: key === "handle" ? "asc" : "desc" };
    render();
  });

  resultsEl.innerHTML = UI.emptyState(
    "No scan yet",
    "Enter your handle and press Scan. One scan costs about one X API request per 1,000 follows; results are cached for 6 hours."
  );
})();
