/* Followed Accounts: Settings → X Intelligence.

   The accounts X Intelligence follows, managed from one place instead of one
   theme at a time. The Manage Accounts dialog on the X Intelligence page is
   scoped to the theme on screen; this card is the whole list, with every
   theme's membership side by side, so "which themes is @x in" and "what is
   in no theme at all" are one glance rather than a tour of the switcher.

   What it does, all server-persisted through the existing endpoints:

     - list, search and filter every tracked account (by theme, by "in no
       theme", and after a scan, by "not in your X follows");
     - edit an account's label and category (PATCH /api/x/accounts/config/:h);
     - toggle its membership in each theme (POST/DELETE
       /api/x/templates/:id/accounts);
     - add a new account into a chosen theme, or stop tracking one entirely;
     - import from the accounts you follow on X: one scan through
       GET /api/x/following (admin-gated, spends X API credits, cached for six
       hours on the server) lists the follows that are not tracked yet, and
       the ones you tick are added in one go.

   Reads are public (/api/x/accounts/config and /api/x/templates), so the
   list renders before anyone is asked for a key; every write goes through
   AdminKey.fetchOrSession like the rest of Settings.

   The filtering and import helpers are pure and exported for tests.

     XAccountsSettings.mount(container) -> { reload() } */
(function (root, factory) {
  "use strict";
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.XAccountsSettings = api;
})(typeof window !== "undefined" ? window : null, function () {
  "use strict";

  // Mirrors the server rule in src/services/x-account-registry.js; the
  // server's check is the one that guards the store.
  var HANDLE_PATTERN = /^[A-Za-z0-9_]{1,15}$/;
  // Shared with the Following tab on X Intelligence, so a handle typed in
  // either place is remembered by both.
  var HANDLE_KEY = "xFollowingHandle";
  // Small pages: the card is mostly read on a phone, and search or a theme
  // filter finds an account faster than scrolling 200 rows.
  var PAGE_SIZE = 12;
  var IMPORT_PAGE_SIZE = 60;
  var DAY_MS = 24 * 60 * 60 * 1000;

  var SCOPE_ALL = "";
  var SCOPE_NONE = "__none__";
  var SCOPE_UNFOLLOWED = "__unfollowed__";

  function normalizeHandle(value) {
    return String(value == null ? "" : value).trim().replace(/^@+/, "").trim();
  }

  function canonical(value) {
    return normalizeHandle(value).toLowerCase();
  }

  function validateHandle(value) {
    var handle = normalizeHandle(value);
    if (!handle) return { ok: false, reason: "Enter an X handle." };
    if (!HANDLE_PATTERN.test(handle)) {
      return { ok: false, reason: "Handles are 1-15 letters, numbers or underscores." };
    }
    return { ok: true, handle: handle };
  }

  /* The ids of the templates (themes) that list this handle, in template
     order. Case-insensitive, as X handles are. */
  function themesFor(handle, templates) {
    var wanted = canonical(handle);
    return (templates || []).filter(function (template) {
      return (template.handles || []).some(function (entry) { return canonical(entry) === wanted; });
    }).map(function (template) { return template.id; });
  }

  /* Sorted, de-duplicated categories in use, for the category suggestions. */
  function categoriesOf(accounts, extra) {
    var seen = {};
    var out = [];
    (accounts || []).map(function (a) { return a && a.category; }).concat(extra || []).forEach(function (c) {
      var value = String(c || "").trim();
      if (!value || seen[value.toLowerCase()]) return;
      seen[value.toLowerCase()] = true;
      out.push(value);
    });
    return out.sort(function (a, b) { return a.localeCompare(b); });
  }

  /* The accounts a scope and search box select.

       scope: "" (all), "__none__" (in no theme), "__unfollowed__" (tracked
              but missing from the last follow scan), or a template id.
       query: matched against handle, label and category. */
  function filterAccounts(accounts, templates, options) {
    var opts = options || {};
    var scope = opts.scope || SCOPE_ALL;
    var query = String(opts.query || "").trim().replace(/^@+/, "").toLowerCase();
    var followed = opts.followed || null;
    var byTemplate = null;
    if (scope !== SCOPE_ALL && scope !== SCOPE_NONE && scope !== SCOPE_UNFOLLOWED) {
      var template = (templates || []).filter(function (t) { return t.id === scope; })[0];
      byTemplate = {};
      ((template && template.handles) || []).forEach(function (h) { byTemplate[canonical(h)] = true; });
    }
    return (accounts || []).filter(function (account) {
      var key = canonical(account.handle);
      if (byTemplate && !byTemplate[key]) return false;
      if (scope === SCOPE_NONE && themesFor(account.handle, templates).length) return false;
      if (scope === SCOPE_UNFOLLOWED && (!followed || followed[key])) return false;
      if (!query) return true;
      return [account.handle, account.label, account.category].some(function (field) {
        return String(field || "").toLowerCase().indexOf(query) !== -1;
      });
    });
  }

  /* A lookup of the handles in a follow scan, for "not in your X follows". */
  function followedSet(scan) {
    var out = {};
    ((scan && scan.follows) || []).forEach(function (f) { if (f && f.handle) out[canonical(f.handle)] = true; });
    return out;
  }

  /* The follows from a scan that are not tracked yet, largest accounts
     first, narrowed by a search over handle and display name. Protected
     accounts are kept: the feed cannot read them, so they are flagged in the
     list rather than silently hidden. */
  function untrackedFollows(scan, accounts, query) {
    var tracked = {};
    (accounts || []).forEach(function (a) { tracked[canonical(a.handle)] = true; });
    var q = String(query || "").trim().replace(/^@+/, "").toLowerCase();
    return ((scan && scan.follows) || []).filter(function (f) {
      if (!f || !f.handle || tracked[canonical(f.handle)]) return false;
      if (!q) return true;
      return String(f.handle).toLowerCase().indexOf(q) !== -1 || String(f.name || "").toLowerCase().indexOf(q) !== -1;
    }).sort(function (a, b) {
      return (b.followers || 0) - (a.followers || 0) || String(a.handle).localeCompare(String(b.handle));
    });
  }

  function compactNumber(n) {
    if (n == null || !isFinite(n)) return "—";
    if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(/\.0$/, "") + "M";
    if (n >= 1e3) return (n / 1e3).toFixed(n >= 1e4 ? 0 : 1).replace(/\.0$/, "") + "K";
    return String(n);
  }

  function sinceLabel(iso, now) {
    if (!iso) return "never posted";
    var t = Date.parse(iso);
    if (!isFinite(t)) return "—";
    var days = Math.floor(((now || Date.now()) - t) / DAY_MS);
    if (days < 1) return "posted today";
    if (days < 60) return "posted " + days + "d ago";
    if (days < 730) return "posted " + Math.round(days / 30) + "mo ago";
    return "posted " + Math.round(days / 365) + "y ago";
  }

  /* ── DOM ─────────────────────────────────────────────────────────── */

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function failure(res) {
    return res.json().catch(function () { return {}; }).then(function (body) {
      throw new Error(body.error || ("Request failed (HTTP " + res.status + ")"));
    });
  }

  function write(url, options) {
    return window.AdminKey.fetchOrSession(url, options).then(function (res) {
      return res.ok ? res.json() : failure(res);
    });
  }

  function jsonBody(method, body) {
    return { method: method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) };
  }

  function storeHandle(value) {
    try { localStorage.setItem(HANDLE_KEY, value); } catch (e) { /* private mode */ }
  }
  function loadHandle() {
    try { return localStorage.getItem(HANDLE_KEY) || ""; } catch (e) { return ""; }
  }

  /* A bordered, collapsible group inside the card. Open/closed is
     remembered per group, so the card reopens the way it was left. */
  function group(key, title, openByDefault) {
    var details = el("details", "xac-group");
    var stored = "";
    try { stored = localStorage.getItem("xacGroup:" + key) || ""; } catch (e) { /* private mode */ }
    details.open = stored ? stored === "open" : Boolean(openByDefault);
    var summary = el("summary", "xac-group-head");
    var name = el("span", "xac-group-title", title);
    var count = el("span", "xac-group-count");
    summary.appendChild(name);
    summary.appendChild(count);
    details.appendChild(summary);
    var body = el("div", "xac-group-body");
    details.appendChild(body);
    details.addEventListener("toggle", function () {
      try { localStorage.setItem("xacGroup:" + key, details.open ? "open" : "closed"); } catch (e) { /* ignore */ }
    });
    return {
      details: details,
      body: body,
      setCount: function (text) { count.textContent = text || ""; },
    };
  }

  /* A bordered panel opened by a button in the card's top bar rather than
     by its own header, with a ✕ to put it away again. */
  function panel(title) {
    var wrap = el("div", "xac-group xac-panel");
    wrap.hidden = true;
    var head = el("div", "xac-group-head xac-panel-head");
    head.appendChild(el("span", "xac-group-title", title));
    var close = el("button", "screener-remove xac-panel-close", "✕");
    close.type = "button";
    close.setAttribute("aria-label", "Close " + title);
    head.appendChild(close);
    wrap.appendChild(head);
    var body = el("div", "xac-group-body");
    wrap.appendChild(body);
    return { node: wrap, body: body, close: close };
  }

  function mount(container) {
    var state = {
      accounts: [],
      templates: [],
      defaultTemplateId: "",
      baseCategories: [],
      scope: SCOPE_ALL,
      query: "",
      limit: PAGE_SIZE,
      scan: null,
      importQuery: "",
      importLimit: IMPORT_PAGE_SIZE,
      selected: {},
      busy: false,
    };

    container.innerHTML = "";

    // Status
    var statusRow = el("div", "tg-status-row");
    var pill = el("span", "status-pill off", "⏳ Loading…");
    statusRow.appendChild(pill);
    container.appendChild(statusRow);

    // Toolbar
    var toolbar = el("div", "xac-toolbar");
    var search = el("input", "xac-input xac-search");
    search.type = "search";
    search.placeholder = "Search handle, label or category";
    search.setAttribute("aria-label", "Search followed accounts");
    var scopeSelect = el("select", "xac-input xac-scope");
    scopeSelect.setAttribute("aria-label", "Show accounts in");
    toolbar.appendChild(search);
    toolbar.appendChild(scopeSelect);
    var listGroup = group("list", "Accounts", true);
    container.appendChild(listGroup.details);
    listGroup.body.appendChild(toolbar);

    var listEl = el("div", "xac-list");
    listEl.setAttribute("aria-live", "polite");
    listGroup.body.appendChild(listEl);
    var moreBtn = el("button", "settings-action-btn xac-more", "");
    moreBtn.type = "button";
    moreBtn.style.display = "none";
    listGroup.body.appendChild(moreBtn);

    var datalist = el("datalist");
    datalist.id = "xacCategories";
    container.appendChild(datalist);

    // Add form
    var addGroup = panel("Follow a new account");
    var addWrap = addGroup.body;
    var addRow = el("div", "xac-add-row");
    var addHandle = el("input", "xac-input");
    addHandle.placeholder = "@handle";
    addHandle.setAttribute("aria-label", "New account handle");
    addHandle.autocomplete = "off";
    addHandle.spellcheck = false;
    var addLabel = el("input", "xac-input");
    addLabel.placeholder = "Label (optional)";
    addLabel.setAttribute("aria-label", "New account label");
    var addCategory = el("input", "xac-input");
    addCategory.placeholder = "Category";
    addCategory.setAttribute("aria-label", "New account category");
    addCategory.setAttribute("list", "xacCategories");
    var addTheme = el("select", "xac-input");
    addTheme.setAttribute("aria-label", "Theme for the new account");
    var addBtn = el("button", "settings-action-btn primary", "Follow");
    addBtn.type = "button";
    [addHandle, addLabel, addCategory, addTheme, addBtn].forEach(function (n) { addRow.appendChild(n); });
    addWrap.appendChild(addRow);


    // Import from X follows
    var importGroup = panel("Import from your X follows");
    // The new-follows count rides on the Import button, visible while closed.
    importGroup.setCount = function (text) { openImportBtn.textContent = "Import from X" + (text ? " (" + text + ")" : ""); };
    var importBody = importGroup.body;
    importBody.appendChild(el("div", "settings-row-sub",
      "Scans who a handle follows on X and lists the follows X Intelligence is not tracking yet. " +
      "A scan spends X API credits and is cached on the server for six hours; Rescan forces a fresh one."));
    var scanRow = el("div", "xac-add-row xac-scan-row");
    var scanHandle = el("input", "xac-input");
    scanHandle.placeholder = "Your X handle";
    scanHandle.setAttribute("aria-label", "Your X handle");
    scanHandle.value = loadHandle();
    scanHandle.autocomplete = "off";
    scanHandle.spellcheck = false;
    var scanBtn = el("button", "settings-action-btn", "Scan follows");
    scanBtn.type = "button";
    var rescanBtn = el("button", "settings-action-btn", "Rescan");
    rescanBtn.type = "button";
    rescanBtn.style.display = "none";
    [scanHandle, scanBtn, rescanBtn].forEach(function (n) { scanRow.appendChild(n); });
    importBody.appendChild(scanRow);
    var importInfo = el("div", "screener-note xac-import-info");
    importBody.appendChild(importInfo);
    var importTools = el("div", "xac-add-row xac-import-tools");
    importTools.style.display = "none";
    var importSearch = el("input", "xac-input");
    importSearch.type = "search";
    importSearch.placeholder = "Filter follows";
    importSearch.setAttribute("aria-label", "Filter follows");
    var selectAllBtn = el("button", "settings-action-btn", "Select shown");
    selectAllBtn.type = "button";
    var clearSelBtn = el("button", "settings-action-btn", "Clear");
    clearSelBtn.type = "button";
    [importSearch, selectAllBtn, clearSelBtn].forEach(function (n) { importTools.appendChild(n); });
    importBody.appendChild(importTools);
    var importList = el("div", "xac-import-list");
    importBody.appendChild(importList);
    var importMore = el("button", "settings-action-btn xac-more", "");
    importMore.type = "button";
    importMore.style.display = "none";
    importBody.appendChild(importMore);
    var importAct = el("div", "xac-add-row xac-import-act");
    importAct.style.display = "none";
    var importCategory = el("input", "xac-input");
    importCategory.placeholder = "Category for imports";
    importCategory.setAttribute("aria-label", "Category for imported accounts");
    importCategory.setAttribute("list", "xacCategories");
    var importTheme = el("select", "xac-input");
    importTheme.setAttribute("aria-label", "Theme for imported accounts");
    var importBtn = el("button", "settings-action-btn primary", "Follow selected");
    importBtn.type = "button";
    [importCategory, importTheme, importBtn].forEach(function (n) { importAct.appendChild(n); });
    importBody.appendChild(importAct);

    // Top bar: adding comes first, above the list, behind its own buttons.
    var topbar = el("div", "xac-topbar");
    var openAddBtn = el("button", "settings-action-btn primary", "+ Add account to follow");
    openAddBtn.type = "button";
    var openImportBtn = el("button", "settings-action-btn", "Import from X");
    openImportBtn.type = "button";
    topbar.appendChild(openAddBtn);
    topbar.appendChild(openImportBtn);
    container.insertBefore(topbar, listGroup.details);
    container.insertBefore(addGroup.node, listGroup.details);
    container.insertBefore(importGroup.node, listGroup.details);

    function showPanel(which, on) {
      which.node.hidden = !on;
      var btn = which === addGroup ? openAddBtn : openImportBtn;
      btn.setAttribute("aria-expanded", on ? "true" : "false");
    }
    openAddBtn.setAttribute("aria-expanded", "false");
    openImportBtn.setAttribute("aria-expanded", "false");
    openAddBtn.addEventListener("click", function () {
      var on = addGroup.node.hidden;
      showPanel(addGroup, on);
      if (on) addHandle.focus();
    });
    openImportBtn.addEventListener("click", function () {
      var on = importGroup.node.hidden;
      showPanel(importGroup, on);
      if (on) scanHandle.focus();
    });
    addGroup.close.addEventListener("click", function () { showPanel(addGroup, false); openAddBtn.focus(); });
    importGroup.close.addEventListener("click", function () { showPanel(importGroup, false); openImportBtn.focus(); });

    var actions = el("div", "screener-actions");
    var reloadBtn = el("button", "settings-action-btn", "Reload");
    reloadBtn.type = "button";
    var link = el("a", "settings-action-btn", "Open X Intelligence");
    link.href = "/x-intelligence.html";
    var statusEl = el("span", "screener-note");
    statusEl.setAttribute("role", "status");
    actions.appendChild(reloadBtn);
    actions.appendChild(link);
    actions.appendChild(statusEl);
    container.appendChild(actions);

    function setStatus(message, isError) {
      statusEl.textContent = message || "";
      statusEl.classList.toggle("error", Boolean(isError));
    }

    function templateName(id) {
      var t = state.templates.filter(function (x) { return x.id === id; })[0];
      return t ? t.name : id;
    }

    function adopt(data) {
      if (data.accounts) state.accounts = data.accounts;
      if (data.templates) state.templates = data.templates;
    }

    function fillThemeSelect(select, keep) {
      var previous = keep ? select.value : "";
      select.innerHTML = "";
      state.templates.forEach(function (t) {
        var opt = el("option", "", t.name);
        opt.value = t.id;
        select.appendChild(opt);
      });
      select.value = previous && state.templates.some(function (t) { return t.id === previous; })
        ? previous
        : (state.defaultTemplateId || (state.templates[0] && state.templates[0].id) || "");
    }

    function renderScopes() {
      var current = state.scope;
      scopeSelect.innerHTML = "";
      function add(value, label) {
        var opt = el("option", "", label);
        opt.value = value;
        scopeSelect.appendChild(opt);
      }
      add(SCOPE_ALL, "All themes (" + state.accounts.length + ")");
      state.templates.forEach(function (t) {
        add(t.id, t.name + " (" + filterAccounts(state.accounts, state.templates, { scope: t.id }).length + ")");
      });
      add(SCOPE_NONE, "In no theme (" + filterAccounts(state.accounts, state.templates, { scope: SCOPE_NONE }).length + ")");
      if (state.scan) {
        var followed = followedSet(state.scan);
        add(SCOPE_UNFOLLOWED, "Not in your X follows (" +
          filterAccounts(state.accounts, state.templates, { scope: SCOPE_UNFOLLOWED, followed: followed }).length + ")");
      }
      var values = Array.prototype.map.call(scopeSelect.options, function (o) { return o.value; });
      state.scope = values.indexOf(current) !== -1 ? current : SCOPE_ALL;
      scopeSelect.value = state.scope;
    }

    function renderPill() {
      pill.className = "status-pill ok";
      pill.textContent = "✅ Following " + state.accounts.length + " account" +
        (state.accounts.length === 1 ? "" : "s") + " · " + state.templates.length + " theme" +
        (state.templates.length === 1 ? "" : "s");
    }

    function renderCategories() {
      datalist.innerHTML = "";
      categoriesOf(state.accounts, state.baseCategories).forEach(function (c) {
        var opt = el("option");
        opt.value = c;
        datalist.appendChild(opt);
      });
    }

    function themeChip(account, template) {
      var member = themesFor(account.handle, [template]).length > 0;
      var chip = el("button", "xac-chip" + (member ? " on" : ""), template.name);
      chip.type = "button";
      chip.setAttribute("aria-pressed", member ? "true" : "false");
      chip.title = member ? "Remove @" + account.handle + " from " + template.name : "Add @" + account.handle + " to " + template.name;
      chip.addEventListener("click", function () {
        var on = chip.getAttribute("aria-pressed") === "true";
        chip.disabled = true;
        var url = "/api/x/templates/" + encodeURIComponent(template.id) + "/accounts";
        var request = on
          ? write(url + "/" + encodeURIComponent(account.handle), { method: "DELETE" })
          : write(url, jsonBody("POST", { handle: account.handle }));
        request.then(function (data) {
          adopt(data);
          chip.classList.toggle("on", !on);
          chip.setAttribute("aria-pressed", on ? "false" : "true");
          chip.title = (!on ? "Remove @" : "Add @") + account.handle + (!on ? " from " : " to ") + template.name;
          renderScopes();
          setStatus((on ? "Removed @" + account.handle + " from " : "Added @" + account.handle + " to ") + template.name + ".");
        }).catch(function (err) {
          setStatus("⚠ " + err.message, true);
        }).finally(function () { chip.disabled = false; });
      });
      return chip;
    }

    function editField(account, field, placeholder) {
      var input = el("input", "xac-input");
      input.value = account[field] || "";
      input.placeholder = placeholder;
      input.setAttribute("aria-label", (field === "label" ? "Label" : "Category") + " for @" + account.handle);
      if (field === "category") input.setAttribute("list", "xacCategories");
      input.addEventListener("change", function () {
        var value = input.value.trim();
        if (value === (account[field] || "")) return;
        if (field === "category" && !value) {
          input.value = account.category || "";
          setStatus("⚠ A category is required.", true);
          return;
        }
        var body = {};
        body[field] = value;
        input.disabled = true;
        write("/api/x/accounts/config/" + encodeURIComponent(account.handle), jsonBody("PATCH", body))
          .then(function (data) {
            // Updated in place rather than re-rendered, so tabbing from the
            // label to the category does not lose the cursor.
            adopt(data);
            account.label = data.updated.label;
            account.category = data.updated.category;
            input.value = data.updated[field] || "";
            renderCategories();
            setStatus("Saved @" + account.handle + ".");
          })
          .catch(function (err) {
            input.value = account[field] || "";
            setStatus("⚠ " + err.message, true);
          })
          .finally(function () { input.disabled = false; });
      });
      return input;
    }

    function accountRow(account) {
      var row = el("div", "xac-row");
      var who = el("div", "xac-who");
      var a = el("a", "xac-handle", "@" + account.handle);
      a.href = "https://x.com/" + encodeURIComponent(account.handle);
      a.target = "_blank";
      a.rel = "noopener";
      who.appendChild(a);
      if (state.scan && !followedSet(state.scan)[canonical(account.handle)]) {
        who.appendChild(el("span", "xac-flag", "not followed on X"));
      }
      row.appendChild(who);

      var fields = el("div", "xac-fields");
      fields.appendChild(editField(account, "label", "Label"));
      fields.appendChild(editField(account, "category", "Category"));
      row.appendChild(fields);

      var remove = el("button", "screener-remove xac-remove", "✕");
      remove.type = "button";
      remove.title = "Stop following @" + account.handle + " everywhere";
      remove.setAttribute("aria-label", "Stop following @" + account.handle);
      remove.addEventListener("click", function () {
        if (!window.confirm("Stop following @" + account.handle + " in X Intelligence? It leaves every theme and its cached posts are discarded.")) return;
        remove.disabled = true;
        write("/api/x/accounts/config/" + encodeURIComponent(account.handle), { method: "DELETE" })
          .then(function (data) {
            adopt(data);
            setStatus("Stopped following @" + account.handle + ".");
            renderAll();
          })
          .catch(function (err) {
            remove.disabled = false;
            setStatus("⚠ " + err.message, true);
          });
      });
      row.appendChild(remove);

      var chips = el("div", "xac-chips");
      state.templates.forEach(function (t) { chips.appendChild(themeChip(account, t)); });
      if (!state.templates.length) chips.appendChild(el("span", "screener-note", "No themes defined."));
      row.appendChild(chips);
      return row;
    }

    function renderList() {
      listEl.innerHTML = "";
      var rows = filterAccounts(state.accounts, state.templates, {
        scope: state.scope,
        query: state.query,
        followed: state.scan ? followedSet(state.scan) : null,
      });
      listGroup.setCount(rows.length === state.accounts.length
        ? String(rows.length)
        : rows.length + " of " + state.accounts.length);
      if (!rows.length) {
        listEl.appendChild(el("div", "xbc-empty", state.accounts.length
          ? "No accounts match this filter."
          : "X Intelligence is not following any accounts yet. Add one below."));
      }
      rows.slice(0, state.limit).forEach(function (account) { listEl.appendChild(accountRow(account)); });
      var hidden = rows.length - Math.min(rows.length, state.limit);
      moreBtn.style.display = hidden > 0 ? "" : "none";
      moreBtn.textContent = "Show " + Math.min(hidden, PAGE_SIZE) + " more (" + hidden + " hidden)";
    }

    function renderImport() {
      importList.innerHTML = "";
      var scan = state.scan;
      rescanBtn.style.display = scan ? "" : "none";
      importTools.style.display = scan ? "" : "none";
      if (!scan) {
        importAct.style.display = "none";
        importMore.style.display = "none";
        return;
      }
      var all = untrackedFollows(scan, state.accounts, "");
      var rows = untrackedFollows(scan, state.accounts, state.importQuery);
      var tracked = (scan.follows || []).length - all.length;
      importGroup.setCount(all.length + " new");
      importInfo.textContent = "@" + scan.handle + " follows " + compactNumber(scan.followingCount) +
        (scan.truncated ? " (first " + scan.scannedCount + " scanned)" : "") + " · " + tracked +
        " already followed here · " + all.length + " not yet" +
        (scan.fetchedAt ? " · scanned " + new Date(scan.fetchedAt).toLocaleString() + (scan.cached ? " (cached)" : "") : "");
      importInfo.classList.remove("error");
      if (!rows.length) {
        importList.appendChild(el("div", "xbc-empty", all.length ? "No follows match this filter." : "Every account you follow is already followed here."));
      }
      rows.slice(0, state.importLimit).forEach(function (f) {
        var key = canonical(f.handle);
        var label = el("label", "xac-follow");
        var box = el("input");
        box.type = "checkbox";
        box.checked = Boolean(state.selected[key]);
        box.addEventListener("change", function () {
          if (box.checked) state.selected[key] = f; else delete state.selected[key];
          renderImportAction();
        });
        label.appendChild(box);
        var name = el("span", "xac-follow-name");
        name.appendChild(el("strong", "", "@" + f.handle));
        if (f.name && f.name !== f.handle) name.appendChild(document.createTextNode(" " + f.name));
        label.appendChild(name);
        var meta = el("span", "xac-follow-meta", compactNumber(f.followers) + " followers · " + sinceLabel(f.lastPostAt));
        if (f.protected) meta.textContent += " · protected (feed cannot read it)";
        label.appendChild(meta);
        importList.appendChild(label);
      });
      var hidden = rows.length - Math.min(rows.length, state.importLimit);
      importMore.style.display = hidden > 0 ? "" : "none";
      importMore.textContent = "Show " + Math.min(hidden, IMPORT_PAGE_SIZE) + " more (" + hidden + " hidden)";
      renderImportAction();
    }

    function selectedFollows() {
      return Object.keys(state.selected).map(function (k) { return state.selected[k]; });
    }

    function renderImportAction() {
      var count = selectedFollows().length;
      importAct.style.display = state.scan ? "" : "none";
      importBtn.textContent = count ? "Follow selected (" + count + ")" : "Follow selected";
      importBtn.disabled = !count || state.busy;
    }

    function renderAll() {
      renderPill();
      renderScopes();
      renderCategories();
      fillThemeSelect(addTheme, true);
      fillThemeSelect(importTheme, true);
      renderList();
      renderImport();
    }

    function load() {
      pill.className = "status-pill off";
      pill.textContent = "⏳ Loading…";
      return Promise.all([
        fetch("/api/x/accounts/config").then(function (r) { return r.ok ? r.json() : failure(r); }),
        fetch("/api/x/templates").then(function (r) { return r.ok ? r.json() : failure(r); }),
      ]).then(function (results) {
        state.accounts = results[0].accounts || [];
        state.baseCategories = results[0].categories || [];
        state.templates = results[1].templates || [];
        state.defaultTemplateId = results[1].defaultTemplateId || "";
        if (!addCategory.value && state.baseCategories[0]) addCategory.value = state.baseCategories[0];
        if (!importCategory.value && state.baseCategories[0]) importCategory.value = state.baseCategories[0];
        renderAll();
        var reg = results[0].registry;
        if (reg && (reg.loadState === "corrupt" || reg.loadState === "unreadable")) {
          setStatus("⚠ The saved account list could not be read" + (reg.loadError ? ": " + reg.loadError : "") + ".", true);
        }
      }).catch(function (err) {
        pill.className = "status-pill off";
        pill.textContent = "⚠ Unavailable";
        listEl.innerHTML = "";
        setStatus("⚠ " + err.message, true);
      });
    }

    function doAdd() {
      var check = validateHandle(addHandle.value);
      if (!check.ok) { setStatus("⚠ " + check.reason, true); addHandle.focus(); return; }
      var dup = state.accounts.filter(function (a) { return canonical(a.handle) === canonical(check.handle); })[0];
      if (dup) {
        var where = themesFor(dup.handle, state.templates).map(templateName);
        setStatus("⚠ @" + dup.handle + " is already followed" + (where.length ? " (" + where.join(", ") + ")" : " (in no theme)") + ". Use its theme chips below.", true);
        return;
      }
      var category = addCategory.value.trim();
      if (!category) { setStatus("⚠ A category is required.", true); addCategory.focus(); return; }
      addBtn.disabled = true;
      setStatus("Adding @" + check.handle + "…");
      write("/api/x/accounts/config", jsonBody("POST", {
        handle: check.handle,
        label: addLabel.value.trim(),
        category: category,
        template: addTheme.value || undefined,
      })).then(function (data) {
        adopt(data);
        addHandle.value = "";
        addLabel.value = "";
        setStatus("Now following @" + data.added.handle + " in " + templateName(addTheme.value) + ".");
        renderAll();
        addHandle.focus();
      }).catch(function (err) {
        setStatus("⚠ " + err.message, true);
      }).finally(function () { addBtn.disabled = false; });
    }

    function doScan(refresh) {
      var check = validateHandle(scanHandle.value);
      if (!check.ok) {
        importInfo.textContent = "⚠ " + check.reason;
        importInfo.classList.add("error");
        return;
      }
      storeHandle(check.handle);
      scanBtn.disabled = true;
      rescanBtn.disabled = true;
      importInfo.classList.remove("error");
      importInfo.textContent = "Scanning who @" + check.handle + " follows…";
      write("/api/x/following?handle=" + encodeURIComponent(check.handle) + (refresh ? "&refresh=1" : ""))
        .then(function (data) {
          state.scan = data;
          state.selected = {};
          state.importLimit = IMPORT_PAGE_SIZE;
          renderAll();
        })
        .catch(function (err) {
          importInfo.textContent = "⚠ " + err.message;
          importInfo.classList.add("error");
        })
        .finally(function () { scanBtn.disabled = false; rescanBtn.disabled = false; });
    }

    function doImport() {
      var picks = selectedFollows();
      var category = importCategory.value.trim();
      if (!picks.length) return;
      if (!category) { setStatus("⚠ Choose a category for the imported accounts.", true); importCategory.focus(); return; }
      var theme = importTheme.value;
      state.busy = true;
      renderImportAction();
      var added = 0;
      var failed = [];
      // One at a time: the registry write is serialized on the server anyway,
      // and a sequential run reports exactly which handle a failure was.
      var chain = picks.reduce(function (p, f) {
        return p.then(function () {
          setStatus("Following @" + f.handle + "… (" + (added + failed.length + 1) + "/" + picks.length + ")");
          return write("/api/x/accounts/config", jsonBody("POST", {
            handle: f.handle,
            label: f.name && f.name !== f.handle ? f.name : "",
            category: category,
            template: theme || undefined,
          })).then(function (data) {
            adopt(data);
            added += 1;
            delete state.selected[canonical(f.handle)];
          }).catch(function (err) {
            failed.push("@" + f.handle + ": " + err.message);
            // A missing key ends the run instead of failing every row.
            if (/admin key required/i.test(err.message)) throw err;
          });
        });
      }, Promise.resolve());
      chain.catch(function () { /* reported below */ }).then(function () {
        state.busy = false;
        renderAll();
        if (failed.length) {
          setStatus("⚠ Followed " + added + " of " + picks.length + ". " + failed.slice(0, 3).join(" · ") + (failed.length > 3 ? " …" : ""), true);
        } else {
          setStatus("Now following " + added + " account" + (added === 1 ? "" : "s") + " in " + templateName(theme) + ".");
        }
      });
    }

    search.addEventListener("input", function () { state.query = search.value; state.limit = PAGE_SIZE; renderList(); });
    scopeSelect.addEventListener("change", function () { state.scope = scopeSelect.value; state.limit = PAGE_SIZE; renderList(); });
    moreBtn.addEventListener("click", function () { state.limit += PAGE_SIZE; renderList(); });
    addBtn.addEventListener("click", doAdd);
    [addHandle, addLabel, addCategory].forEach(function (input) {
      input.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); doAdd(); } });
    });
    scanBtn.addEventListener("click", function () { doScan(false); });
    rescanBtn.addEventListener("click", function () { doScan(true); });
    scanHandle.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); doScan(false); } });
    importSearch.addEventListener("input", function () { state.importQuery = importSearch.value; state.importLimit = IMPORT_PAGE_SIZE; renderImport(); });
    importMore.addEventListener("click", function () { state.importLimit += IMPORT_PAGE_SIZE; renderImport(); });
    selectAllBtn.addEventListener("click", function () {
      untrackedFollows(state.scan, state.accounts, state.importQuery).slice(0, state.importLimit).forEach(function (f) {
        state.selected[canonical(f.handle)] = f;
      });
      renderImport();
    });
    clearSelBtn.addEventListener("click", function () { state.selected = {}; renderImport(); });
    importBtn.addEventListener("click", doImport);
    reloadBtn.addEventListener("click", function () { setStatus(""); load(); });

    load();
    return { reload: load };
  }

  return {
    mount: mount,
    validateHandle: validateHandle,
    themesFor: themesFor,
    categoriesOf: categoriesOf,
    filterAccounts: filterAccounts,
    followedSet: followedSet,
    untrackedFollows: untrackedFollows,
    compactNumber: compactNumber,
    sinceLabel: sinceLabel,
    SCOPE_ALL: SCOPE_ALL,
    SCOPE_NONE: SCOPE_NONE,
    SCOPE_UNFOLLOWED: SCOPE_UNFOLLOWED,
  };
});
