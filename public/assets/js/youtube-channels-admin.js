(function (root, factory) {
  "use strict";
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.YoutubeChannelsAdmin = api;
})(typeof window !== "undefined" ? window : null, function () {
  "use strict";

  var HANDLE_PATTERN = /^[A-Za-z0-9._-]{3,30}$/;
  var CHANNEL_ID_PATTERN = /^UC[A-Za-z0-9_-]{22}$/;
  var UNCATEGORIZED_ID = "uncategorized";

  function normalizeHandle(value) {
    var raw = String(value == null ? "" : value).trim();
    var url = raw.match(/(?:youtube\.com\/(?:@|c\/|user\/))([^/?#]+)/i);
    return String(url ? url[1] : raw).replace(/^@+/, "").trim();
  }
  function validateHandle(value) {
    var handle = normalizeHandle(value);
    if (!handle) return { ok: false, reason: "Enter a YouTube handle." };
    if (!HANDLE_PATTERN.test(handle)) return { ok: false, reason: "Use a YouTube handle or channel URL." };
    return { ok: true, handle: handle };
  }
  function validateChannelId(value) {
    var channelId = String(value == null ? "" : value).trim();
    if (!channelId) return { ok: true, channelId: "" };
    if (!CHANNEL_ID_PATTERN.test(channelId)) return { ok: false, reason: "A channel ID is UC followed by 22 characters." };
    return { ok: true, channelId: channelId };
  }
  function findDuplicate(channels, handle, exceptHandle) {
    var wanted = normalizeHandle(handle).toLowerCase();
    var except = normalizeHandle(exceptHandle).toLowerCase();
    return (channels || []).filter(function (channel) {
      var current = normalizeHandle(channel && channel.handle).toLowerCase();
      return current === wanted && current !== except;
    })[0] || null;
  }
  function isDuplicate(channels, handle) { return Boolean(findDuplicate(channels, handle)); }
  function duplicateMessage(channel) { return "@" + channel.handle + " is already tracked."; }
  function confirmationMessage(handle) { return "Remove @" + handle + " from YouTube Intelligence?"; }
  function categoryKey(value) { return String(value || "").trim().toLowerCase(); }
  function categoryDuplicate(categories, name, exceptId) {
    var wanted = categoryKey(name);
    return (categories || []).filter(function (category) {
      return category.id !== exceptId && categoryKey(category.name) === wanted;
    })[0] || null;
  }
  /**
   * The one place the channel form decides what is wrong, in the order the
   * user can act on it. Returns null when the form is submittable, so the
   * rule can be tested without a DOM.
   */
  function channelFormProblem(input) {
    var fields = input || {};
    if (!fields.handle || !fields.handle.ok) return (fields.handle && fields.handle.reason) || "Enter a YouTube handle.";
    if (!fields.channelId || !fields.channelId.ok) return (fields.channelId && fields.channelId.reason) || "Check the channel ID.";
    if (fields.duplicate) return duplicateMessage(fields.duplicate);
    if (fields.creatingCategory) {
      if (!String(fields.categoryName || "").trim()) return "Enter a name for the new category.";
      if (fields.categoryClash) return "The category \"" + fields.categoryClash.name + "\" already exists.";
    }
    return null;
  }
  /**
   * What is wrong with a mix form, or null when it can be saved. `selected` is
   * the list of chosen handles; `exceptId` is the mix being edited.
   */
  function mixFormProblem(input) {
    var fields = input || {};
    var name = String(fields.name || "").trim();
    if (!name) return "Enter a name for the mix.";
    var clash = (fields.mixes || []).filter(function (mix) {
      return mix.id !== fields.exceptId && categoryKey(mix.name) === categoryKey(name);
    })[0];
    if (clash) return "The mix \"" + clash.name + "\" already exists.";
    if (!fields.selected || !fields.selected.length) return "Pick at least one channel for the mix.";
    return null;
  }
  /** Channels matching a picker search, by name, handle or category. */
  function channelsMatching(channels, search) {
    var query = String(search || "").toLowerCase().trim().replace(/^@+/, "");
    if (!query) return (channels || []).slice();
    return (channels || []).filter(function (channel) {
      return (channel.handle + " " + channel.label + " " + (channel.category || "")).toLowerCase().indexOf(query) >= 0;
    });
  }
  /** What an empty channel list says, given the filter and search in force. */
  function emptyChannelsMessage(categories, filterId, search) {
    var query = String(search || "").trim();
    var category = (categories || []).filter(function (item) { return item.id === filterId; })[0];
    if (query) return "No channels match \"" + query + "\"" + (category ? " in " + category.name + "." : ".");
    if (category) return "No channels in " + category.name + " yet.";
    return "No channels match this search and category.";
  }
  var DAY_MS = 24 * 60 * 60 * 1000;
  var ACTIVITY_WINDOW_DAYS = 30;
  var SORTS = [
    { id: "default", label: "Default order" },
    { id: "fewest", label: "Fewest uploads" },
    { id: "stalest", label: "Oldest last upload" },
  ];
  /**
   * Upload activity per channel handle (lower-cased), from the /api/youtube/channels
   * feed. The feed only carries each channel's latest `cap` videos, so a channel
   * whose every fetched video is inside the window may have posted more: `capped`
   * marks that count as a floor. Scheduled streams have not been uploaded yet.
   */
  function uploadActivity(feedChannels, now, windowDays, cap) {
    var since = now - (windowDays || ACTIVITY_WINDOW_DAYS) * DAY_MS; var out = {};
    (feedChannels || []).forEach(function (channel) {
      if (!channel || !channel.handle) return;
      var key = normalizeHandle(channel.handle).toLowerCase();
      if (!Array.isArray(channel.videos)) { out[key] = { known: false }; return; }
      var times = channel.videos.filter(function (video) { return video && video.state !== "upcoming"; })
        .map(function (video) { return Date.parse(video.publishedAt); })
        .filter(function (time) { return isFinite(time) && time <= now; });
      var recent = times.filter(function (time) { return time >= since; });
      out[key] = {
        known: true,
        count: recent.length,
        capped: Boolean(cap) && times.length >= cap && recent.length === times.length,
        lastUploadAt: times.length ? Math.max.apply(null, times) : null,
      };
    });
    return out;
  }
  function activityFor(activity, channel) {
    return (activity || {})[normalizeHandle(channel && channel.handle).toLowerCase()] || { known: false };
  }
  /**
   * Channels ordered least-active first. "fewest" ranks by uploads in the window,
   * then by the oldest last upload; "stalest" ranks by the oldest last upload.
   * A channel with no uploads at all is the least active; one whose feed could
   * not be read sorts last, because nothing is known about it.
   */
  function sortChannelsByActivity(channels, activity, mode) {
    var list = (channels || []).slice();
    if (mode !== "fewest" && mode !== "stalest") return list;
    function last(item) { return item.a.lastUploadAt == null ? -Infinity : item.a.lastUploadAt; }
    return list.map(function (channel, index) { return { channel: channel, index: index, a: activityFor(activity, channel) }; })
      .sort(function (x, y) {
        if (x.a.known !== y.a.known) return x.a.known ? -1 : 1;
        if (!x.a.known) return x.index - y.index;
        var byCount = x.a.count - y.a.count; var byLast = last(x) - last(y);
        var primary = mode === "fewest" ? byCount || byLast : byLast || byCount;
        return primary || x.index - y.index;
      })
      .map(function (item) { return item.channel; });
  }
  function timeAgo(time, now) {
    var days = Math.floor((now - time) / DAY_MS);
    if (days < 1) return "today";
    if (days < 60) return days + "d ago";
    if (days < 730) return Math.floor(days / 30) + " mo ago";
    return Math.floor(days / 365) + "y ago";
  }
  /** The one-line activity summary shown under a channel's handle. */
  function activityLabel(entry, now, windowDays) {
    if (!entry || !entry.known) return "Upload activity unavailable";
    if (entry.lastUploadAt == null) return "No public uploads found";
    var count = entry.count + (entry.capped ? "+" : "");
    return count + (entry.count === 1 && !entry.capped ? " upload" : " uploads") + " in " + (windowDays || ACTIVITY_WINDOW_DAYS)
      + "d · last " + timeAgo(entry.lastUploadAt, now);
  }
  /** The category a new channel starts in, given the category filter in force. */
  function defaultCategoryFor(filterId) {
    return filterId && filterId !== "all" ? filterId : "";
  }
  function el(doc, tag, className, text) {
    var node = doc.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }
  function button(doc, className, text, onClick) {
    var node = el(doc, "button", className, text); node.type = "button";
    if (onClick) node.addEventListener("click", onClick);
    return node;
  }
  function labeled(doc, text, input, hint) {
    var label = el(doc, "label", "ytm-field");
    label.appendChild(el(doc, "span", "ytm-label", text)); label.appendChild(input);
    if (hint) label.appendChild(el(doc, "span", "ytm-hint", hint));
    return label;
  }
  function readJson(res) {
    return res.json().catch(function () { return {}; }).then(function (body) {
      if (!res.ok) {
        var error = new Error(body.error || "Request failed: " + res.status); error.body = body; throw error;
      }
      return body;
    });
  }

  function open(options) {
    var opts = options || {}; var doc = document; var previousFocus = doc.activeElement;
    // The page's category, when it has one, is where the manager opens: the
    // list starts filtered to it and a new channel is preselected into it.
    // render() drops it back to "all" if the category no longer exists.
    // A mix is not a category, so opening from a mix lands on the Mixes tab.
    var openedOnMix = /^mix:/.test(String(opts.categoryId || ""));
    var state = {
      channels: [], categories: [], mixes: [], tab: openedOnMix ? "mixes" : "channels", search: "",
      filter: openedOnMix ? "all" : opts.categoryId || "all", editor: null, busy: false, changed: false,
      sort: "default", activity: null, activityCap: 0, activityLoading: false,
    };
    var closed = false;
    var confirmation = null;
    var pageRoot = doc.querySelector(".app");
    var pageWasInert = pageRoot && pageRoot.inert;
    var previousOverflow = doc.body.style.overflow;
    if (pageRoot) pageRoot.inert = true;
    doc.body.style.overflow = "hidden";
    var overlay = el(doc, "div", "manage-overlay ytm-overlay");
    overlay.setAttribute("role", "dialog"); overlay.setAttribute("aria-modal", "true"); overlay.setAttribute("aria-labelledby", "ytmTitle");
    var box = el(doc, "div", "manage-box ytm-box");
    var head = el(doc, "div", "manage-head ytm-head");
    var heading = el(doc, "div");
    var title = el(doc, "h2", "manage-title", "Manage YouTube Sources"); title.id = "ytmTitle";
    heading.appendChild(title); heading.appendChild(el(doc, "p", "ytm-subtitle", "Organize channels once, then filter intelligence by category or mix."));
    var close = button(doc, "manage-close", "×", cleanup); close.setAttribute("aria-label", "Close source manager");
    head.appendChild(heading); head.appendChild(close); box.appendChild(head);
    var tabs = el(doc, "div", "ytm-tabs"); tabs.setAttribute("role", "tablist");
    var content = el(doc, "div", "ytm-content"); content.id = "ytmPanel"; content.setAttribute("role", "tabpanel"); content.tabIndex = -1; var status = el(doc, "div", "manage-status ytm-status"); status.setAttribute("role", "status");
    box.appendChild(tabs); box.appendChild(status); box.appendChild(content); overlay.appendChild(box); doc.body.appendChild(overlay);

    function say(message, tone) { status.textContent = message || ""; status.className = "manage-status ytm-status" + (tone ? " is-" + tone : ""); }
    function api(path, options) { return window.AdminKey.fetchOrSession(path, options || {}).then(readJson); }
    function cleanup() {
      if (closed) return;
      closed = true;
      doc.removeEventListener("keydown", onKey, true);
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
      if (pageRoot) pageRoot.inert = pageWasInert;
      doc.body.style.overflow = previousOverflow;
      if (previousFocus && previousFocus.focus) previousFocus.focus();
    }
    function onKey(event) {
      // A credential dialog may be stacked above the manager. Let it own keys.
      if (!overlay.contains(doc.activeElement) && doc.activeElement.closest('[role="dialog"][aria-modal="true"]')) return;
      if (event.key === "Escape") {
        event.preventDefault(); event.stopImmediatePropagation();
        if (confirmation) { if (!confirmation.busy) closeConfirmation(true); }
        else cleanup();
        return;
      }
      if (event.key !== "Tab") return;
      var scope = confirmation ? confirmation.panel : box;
      var focusable = Array.prototype.slice.call(scope.querySelectorAll("button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex='0']")).filter(function (node) {
        return node.tabIndex >= 0 && node.getClientRects().length && !node.closest("[inert]");
      });
      if (!focusable.length) { event.preventDefault(); scope.focus(); return; }
      var first = focusable[0]; var last = focusable[focusable.length - 1];
      if (!scope.contains(doc.activeElement) || (event.shiftKey && doc.activeElement === first)) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && doc.activeElement === last) { event.preventDefault(); first.focus(); }
    }
    function sync(result, notice) {
      if (result.channels) state.channels = result.channels;
      if (result.categories) state.categories = result.categories;
      if (result.mixes) state.mixes = result.mixes;
      state.busy = false; state.changed = true; state.editor = null; render(); say(notice, "ok");
      if (!closed) tabs.querySelector('[aria-selected="true"]').focus();
      if (opts.onChange) opts.onChange(state.channels, result);
    }
    function fail(error) { state.busy = false; say(error.message || "The change could not be saved.", "error"); }
    function setTab(name) { state.tab = name; state.editor = null; say(""); render(); }

    var TABS = ["channels", "categories", "mixes"];
    // Arrow keys move between tabs and only the selected tab is in the tab
    // order, which is what makes a tablist usable from the keyboard: Tab
    // reaches the tab strip once, then Left/Right choose within it.
    function renderTabs() {
      tabs.innerHTML = "";
      TABS.forEach(function (name, index) {
        var selected = state.tab === name;
        var tab = button(doc, "ytm-tab" + (selected ? " active" : ""), name.charAt(0).toUpperCase() + name.slice(1), function () { setTab(name); });
        tab.id = "ytmTab-" + name;
        tab.setAttribute("role", "tab");
        tab.setAttribute("aria-selected", selected ? "true" : "false");
        tab.setAttribute("aria-controls", "ytmPanel");
        tab.tabIndex = selected ? 0 : -1;
        tab.addEventListener("keydown", function (event) {
          var step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
          if (!step && event.key !== "Home" && event.key !== "End") return;
          event.preventDefault();
          var next = event.key === "Home" ? 0
            : event.key === "End" ? TABS.length - 1
            : (index + step + TABS.length) % TABS.length;
          setTab(TABS[next]);
          var moved = tabs.children[next];
          if (moved) moved.focus();
        });
        tabs.appendChild(tab);
      });
      content.setAttribute("aria-labelledby", "ytmTab-" + state.tab);
    }
    function categorySelect(value, includeCreate) {
      var select = el(doc, "select", "manage-input ytm-select");
      state.categories.forEach(function (category) {
        var option = el(doc, "option", "", category.name); option.value = category.id; select.appendChild(option);
      });
      if (includeCreate) { var create = el(doc, "option", "", "+ Create new category"); create.value = "__create__"; select.appendChild(create); }
      // With no categories yet there is nothing to preselect, and defaulting to
      // an ID with no matching option leaves the select rendering blank. Land on
      // "+ Create new category" instead: it is the only thing to do from here.
      var fallback = state.categories[0] ? state.categories[0].id : (includeCreate ? "__create__" : UNCATEGORIZED_ID);
      select.value = value || fallback;
      if (select.selectedIndex < 0) select.selectedIndex = 0;
      return select;
    }
    function confirmDialog(titleText, bodyText, actionText, action, extra) {
      if (confirmation) return;
      var previous = doc.activeElement;
      var shade = el(doc, "div", "ytm-confirm-shade");
      var panel = el(doc, "div", "ytm-confirm"); panel.tabIndex = -1; panel.setAttribute("role", "alertdialog"); panel.setAttribute("aria-modal", "true");
      var heading = el(doc, "h3", "ytm-confirm-title", titleText); heading.id = "ytmConfirmTitle";
      var copy = el(doc, "p", "ytm-confirm-copy", bodyText); copy.id = "ytmConfirmCopy";
      panel.setAttribute("aria-labelledby", heading.id); panel.setAttribute("aria-describedby", copy.id);
      panel.appendChild(heading); panel.appendChild(copy);
      if (extra) panel.appendChild(extra);
      var actions = el(doc, "div", "ytm-actions");
      var cancel = button(doc, "ytm-btn", "Cancel", function () { closeConfirmation(true); }); actions.appendChild(cancel);
      var confirm = button(doc, "ytm-btn danger", actionText, function () {
        confirmation.busy = true; cancel.disabled = true;
        panel.querySelectorAll("select").forEach(function (select) { select.disabled = true; });
        action(confirm);
        panel.focus();
      }); actions.appendChild(confirm);
      panel.appendChild(actions); shade.appendChild(panel); box.appendChild(shade);
      confirmation = { panel: panel, shade: shade, previous: previous, busy: false };
      head.inert = tabs.inert = content.inert = true;
      cancel.focus();
    }
    function closeConfirmation(restoreFocus) {
      if (!confirmation) return;
      var previous = confirmation.previous;
      confirmation.shade.remove(); confirmation = null;
      head.inert = tabs.inert = content.inert = false;
      if (restoreFocus && !closed && previous?.isConnected) previous.focus();
    }

    function renderChannelForm(channel) {
      var editing = Boolean(channel); var form = el(doc, "form", "ytm-editor");
      form.appendChild(el(doc, "h3", "ytm-editor-title", editing ? "Edit channel" : "Add channel"));
      var handle = el(doc, "input", "manage-input"); handle.required = true; handle.value = channel ? "@" + channel.handle : ""; handle.autocomplete = "off";
      var label = el(doc, "input", "manage-input"); label.value = channel?.label || "";
      // Editing keeps the channel's own category; adding uses the category the
      // list is filtered to, so a channel added while viewing Crypto is Crypto.
      var category = categorySelect(channel ? channel.categoryId : defaultCategoryFor(state.filter), true);
      var channelId = el(doc, "input", "manage-input"); channelId.value = channel?.channelId || "";
      // Creating a category happens inline rather than by sending the user to
      // the Categories tab: leaving mid-form would throw away the handle they
      // just typed, which is the one thing this flow must never do.
      var newCategory = el(doc, "input", "manage-input"); newCategory.autocomplete = "off";
      var newCategoryField = labeled(doc, "New category name", newCategory, "Created and assigned when you save.");
      newCategoryField.hidden = true;
      form.appendChild(labeled(doc, "YouTube handle", handle, "Paste @handle or a YouTube channel URL."));
      form.appendChild(labeled(doc, "Display name", label, "Optional; the handle is used if blank."));
      form.appendChild(labeled(doc, "Category", category));
      form.appendChild(newCategoryField);
      var details = el(doc, "details", "ytm-advanced"); details.appendChild(el(doc, "summary", "", "Advanced")); details.appendChild(labeled(doc, "Channel ID", channelId, "Optional UC… identifier.")); form.appendChild(details);
      var error = el(doc, "div", "ytm-inline-error"); error.setAttribute("role", "alert"); form.appendChild(error);
      var actions = el(doc, "div", "ytm-actions"); actions.appendChild(button(doc, "ytm-btn", "Cancel", function () { state.editor = null; render(); }));
      var save = el(doc, "button", "ytm-btn primary", editing ? "Save changes" : "Add channel"); save.type = "submit"; actions.appendChild(save); form.appendChild(actions);
      function syncCreateField(focusIt) {
        var creating = category.value === "__create__";
        newCategoryField.hidden = !creating;
        if (creating && focusIt) newCategory.focus();
      }
      category.addEventListener("change", function () { syncCreateField(true); });
      // Not only on change: with no categories the select already sits on
      // "+ Create new category", so the name field has to be there on open.
      syncCreateField(false);
      form.addEventListener("submit", function (event) {
        event.preventDefault(); if (save.disabled) return;
        var checked = validateHandle(handle.value); var id = validateChannelId(channelId.value);
        var duplicate = checked.ok && findDuplicate(state.channels, checked.handle, channel?.handle);
        var creating = category.value === "__create__";
        var categoryName = newCategory.value.trim();
        var problem = channelFormProblem({
          handle: checked, channelId: id, duplicate: duplicate,
          creatingCategory: creating, categoryName: categoryName,
          categoryClash: creating ? categoryDuplicate(state.categories, categoryName) : null,
        });
        if (problem) { error.textContent = problem; return; }
        error.textContent = "";
        state.busy = true; save.disabled = true; save.textContent = editing ? "Saving…" : "Adding…";
        // The category has to exist before the channel can reference it, so a
        // new one is created first and its ID — never its name — is what the
        // channel is saved with.
        var categoryId = creating
          ? api("/api/youtube/categories/config", {
              method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: categoryName }),
            }).then(function (result) {
              if (result.categories) state.categories = result.categories;
              // Keep the new ID in the form if saving the channel later fails.
              var option = el(doc, "option", "", result.added.name); option.value = result.added.id;
              category.insertBefore(option, category.lastChild); category.value = result.added.id; syncCreateField(false);
              if (opts.onChange) opts.onChange(state.channels, result);
              return result.added.id;
            })
          : Promise.resolve(category.value);
        categoryId.then(function (assigned) {
          var payload = { handle: checked.handle, label: label.value.trim(), categoryId: assigned, channelId: id.channelId };
          return api(editing ? "/api/youtube/channels/config/" + encodeURIComponent(channel.handle) : "/api/youtube/channels/config", {
            method: editing ? "PUT" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
          });
        }).then(function (result) { sync(result, editing ? "Channel saved." : "Channel added."); }).catch(function (problem) {
          fail(problem); error.textContent = problem.message || "The channel could not be saved.";
          save.disabled = false; save.textContent = editing ? "Save changes" : "Add channel";
        });
      });
      setTimeout(function () { handle.focus(); }, 0); return form;
    }

    function channelMatches(channel) {
      var query = state.search.toLowerCase().trim().replace(/^@+/, "");
      return (state.filter === "all" || channel.categoryId === state.filter)
        && (!query || (channel.handle + " " + channel.label).toLowerCase().indexOf(query) >= 0);
    }
    var refreshList = null;
    // Upload activity comes from the same feed the page renders (served from the
    // feed caches, so no extra quota), fetched once on the first non-default sort.
    function loadActivity() {
      if (state.activity || state.activityLoading) return;
      state.activityLoading = true; say("Loading upload activity…");
      fetch("/api/youtube/channels?categoryId=all", { headers: { Accept: "application/json" } }).then(readJson).then(function (body) {
        state.activityLoading = false; if (closed) return;
        state.activityCap = Number(body.meta?.maxVideosPerChannel) || 0;
        state.activity = uploadActivity(body.channels, Date.now(), ACTIVITY_WINDOW_DAYS, state.activityCap);
        say(state.activityCap ? "Counts use each channel's latest " + state.activityCap + " videos; \"+\" means at least that many." : "");
        if (state.tab === "channels" && refreshList) refreshList();
      }).catch(function (error) {
        state.activityLoading = false; if (closed) return;
        say(error.message || "Could not load upload activity.", "error");
      });
    }
    function renderChannels() {
      var wrap = el(doc, "div", "ytm-panel");
      var toolbar = el(doc, "div", "ytm-toolbar");
      var search = el(doc, "input", "manage-input ytm-search"); search.placeholder = "Search channels…"; search.setAttribute("aria-label", "Search channels"); search.value = state.search;
      var filter = el(doc, "select", "manage-input ytm-filter");
      var all = el(doc, "option", "", "All categories"); all.value = "all"; filter.appendChild(all);
      state.categories.forEach(function (category) { var option = el(doc, "option", "", category.name); option.value = category.id; filter.appendChild(option); }); filter.value = state.filter;
      var add = button(doc, "ytm-btn primary", "+ Add Channel", function () { state.editor = { type: "channel", channel: null }; render(); });
      var sort = el(doc, "select", "manage-input ytm-sort"); sort.setAttribute("aria-label", "Sort channels");
      SORTS.forEach(function (item) { var option = el(doc, "option", "", item.label); option.value = item.id; sort.appendChild(option); }); sort.value = state.sort;
      search.addEventListener("input", function () { state.search = search.value; renderList(); }); filter.addEventListener("change", function () { state.filter = filter.value; renderList(); });
      sort.addEventListener("change", function () { state.sort = sort.value; if (state.sort !== "default") loadActivity(); renderList(); });
      toolbar.appendChild(search); toolbar.appendChild(filter); toolbar.appendChild(sort); toolbar.appendChild(add); wrap.appendChild(toolbar);
      if (state.editor?.type === "channel") wrap.appendChild(renderChannelForm(state.editor.channel));
      var list = el(doc, "div", "manage-list ytm-list"); list.setAttribute("aria-label", "Tracked channels");
      function emptyState(message) {
        var empty = el(doc, "div", "manage-empty ytm-empty");
        empty.appendChild(el(doc, "p", "ytm-empty-copy", message));
        empty.appendChild(button(doc, "ytm-btn primary", "Add a channel", function () { state.editor = { type: "channel", channel: null }; render(); }));
        return empty;
      }
      function renderList() {
        list.replaceChildren(); var now = Date.now();
        var shown = sortChannelsByActivity(state.channels.filter(channelMatches), state.activity, state.activity ? state.sort : "default");
        if (!state.channels.length) list.appendChild(emptyState("Add your first YouTube channel to start building intelligence feeds."));
        else if (!shown.length) list.appendChild(emptyState(emptyChannelsMessage(state.categories, state.filter, state.search)));
        shown.forEach(function (channel) {
          var row = el(doc, "div", "manage-row ytm-channel-row"); var identity = el(doc, "div", "manage-row-text");
          identity.appendChild(el(doc, "strong", "ytm-channel-name", channel.label)); identity.appendChild(el(doc, "span", "manage-row-handle", "@" + channel.handle));
          if (state.activity) identity.appendChild(el(doc, "span", "manage-row-meta ytm-activity", activityLabel(activityFor(state.activity, channel), now)));
          var badge = el(doc, "span", "ytm-badge", channel.category || "Uncategorized"); var actions = el(doc, "div", "ytm-row-actions");
          actions.appendChild(button(doc, "ytm-link-btn", "Edit", function () { state.editor = { type: "channel", channel: channel }; render(); }));
          actions.appendChild(button(doc, "ytm-link-btn danger", "Delete", function () {
            confirmDialog("Remove " + channel.label + "?", "This removes the channel from YouTube Intelligence. It does not affect YouTube.", "Remove", function (control) {
              control.disabled = true; control.textContent = "Removing…";
              api("/api/youtube/channels/config/" + encodeURIComponent(channel.handle), { method: "DELETE" })
                .then(function (result) { closeConfirmation(false); sync(result, "Channel removed."); }).catch(function (error) { closeConfirmation(true); fail(error); });
            });
          }));
          row.appendChild(identity); row.appendChild(badge); row.appendChild(actions); list.appendChild(row);
        });
      }
      refreshList = renderList; renderList();
      wrap.appendChild(list); return wrap;
    }

    function categoryForm(category) {
      var form = el(doc, "form", "ytm-category-form"); var input = el(doc, "input", "manage-input");
      var text = category ? "Category name" : "New category name";
      input.value = category?.name || ""; input.required = true;
      var save = el(doc, "button", "ytm-btn primary", category ? "Save" : "+ Add Category"); save.type = "submit";
      form.appendChild(labeled(doc, text, input)); form.appendChild(save);
      form.addEventListener("submit", function (event) {
        event.preventDefault(); if (save.disabled) return;
        var name = input.value.trim(); var duplicate = categoryDuplicate(state.categories, name, category?.id);
        if (!name || duplicate) { say(!name ? "Enter a category name." : "That category already exists.", "error"); input.focus(); return; }
        save.disabled = true; save.textContent = category ? "Saving…" : "Adding…";
        api(category ? "/api/youtube/categories/config/" + encodeURIComponent(category.id) : "/api/youtube/categories/config", {
          method: category ? "PUT" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: name }),
        }).then(function (result) { sync(result, category ? "Category renamed." : "Category created."); }).catch(function (error) {
          fail(error); save.disabled = false; save.textContent = category ? "Save" : "+ Add Category";
        });
      });
      if (category) form.appendChild(button(doc, "ytm-btn", "Cancel", function () { state.editor = null; render(); }));
      if (state.editor?.type === "new-category" || category) setTimeout(function () { input.focus(); }, 0);
      return form;
    }
    function renderCategories() {
      var wrap = el(doc, "div", "ytm-panel");
      var hasFallback = state.categories.some(function (category) { return category.virtual; });
      var copy = "Categories are reusable. Renaming one updates every assigned channel automatically.";
      if (hasFallback) copy += " Uncategorized is shown because it contains channels.";
      wrap.appendChild(el(doc, "p", "ytm-section-copy", copy));
      wrap.appendChild(categoryForm(null));
      var real = state.categories.filter(function (category) { return !category.virtual; });
      if (!real.length) wrap.appendChild(el(doc, "div", "manage-empty", "Create your first category to organize YouTube sources."));
      state.categories.forEach(function (category) {
        if (state.editor?.type === "category" && state.editor.category.id === category.id) { wrap.appendChild(categoryForm(category)); return; }
        var row = el(doc, "div", "manage-row ytm-category-row"); var text = el(doc, "div", "manage-row-text");
        text.appendChild(el(doc, "strong", "ytm-category-name", category.name));
        text.appendChild(el(doc, "span", "manage-row-meta", category.channelCount + (category.channelCount === 1 ? " channel" : " channels")));
        var actions = el(doc, "div", "ytm-row-actions");
        if (category.virtual) {
          actions.appendChild(el(doc, "span", "ytm-system-label", "Protected fallback"));
          row.appendChild(text); row.appendChild(actions); wrap.appendChild(row); return;
        }
        actions.appendChild(button(doc, "ytm-link-btn", "Rename", function () { state.editor = { type: "category", category: category }; render(); }));
        actions.appendChild(button(doc, "ytm-link-btn danger", "Delete", function () {
          var select = null;
          if (category.channelCount) {
            select = categorySelect(UNCATEGORIZED_ID, false);
            Array.prototype.slice.call(select.options).forEach(function (option) {
              if (option.value === category.id || option.value === UNCATEGORIZED_ID) option.remove();
            });
            var uncategorized = el(doc, "option", "", "Move to Uncategorized"); uncategorized.value = UNCATEGORIZED_ID; select.insertBefore(uncategorized, select.firstChild); select.value = UNCATEGORIZED_ID;
          }
          confirmDialog("Delete " + category.name + "?", category.channelCount ? category.name + " contains " + category.channelCount + (category.channelCount === 1 ? " channel. " : " channels. ") + "Choose where they should move." : "This category has no channels and can be safely deleted.", "Delete category", function (control) {
            control.disabled = true; control.textContent = "Deleting…";
            api("/api/youtube/categories/config/" + encodeURIComponent(category.id), {
              method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reassignToCategoryId: select ? select.value : undefined }),
            }).then(function (result) { closeConfirmation(false); sync(result, "Category deleted."); }).catch(function (error) { closeConfirmation(true); fail(error); });
          }, select ? labeled(doc, "Move channels to", select) : null);
        }));
        row.appendChild(text); row.appendChild(actions); wrap.appendChild(row);
      });
      return wrap;
    }
    function mixForm(mix) {
      var form = el(doc, "form", "ytm-editor ytm-mix-editor");
      form.appendChild(el(doc, "h3", "ytm-editor-title", mix ? "Edit mix" : "New mix"));
      var name = el(doc, "input", "manage-input"); name.value = mix ? mix.name : ""; name.autocomplete = "off";
      form.appendChild(labeled(doc, "Mix name", name, "e.g. Morning watch, Macro + crypto."));
      // Chosen handles live here rather than in the checkboxes, so narrowing the
      // list with a search never forgets a channel picked before it.
      var chosen = {};
      (mix ? mix.handles : []).forEach(function (handle) { chosen[handle.toLowerCase()] = handle; });
      function chosenHandles() { return state.channels.filter(function (channel) { return chosen[channel.handle.toLowerCase()]; }).map(function (channel) { return channel.handle; }); }
      var search = el(doc, "input", "manage-input ytm-search"); search.placeholder = "Find channels…"; search.setAttribute("aria-label", "Find channels for this mix");
      var picker = el(doc, "fieldset", "ytm-mix-picker");
      picker.appendChild(el(doc, "legend", "ytm-label", "Channels"));
      var count = el(doc, "span", "ytm-hint ytm-mix-count"); count.setAttribute("aria-live", "polite");
      var list = el(doc, "div", "ytm-mix-list");
      picker.appendChild(search); picker.appendChild(list); picker.appendChild(count);
      form.appendChild(picker);
      function updateCount() {
        var n = chosenHandles().length;
        count.textContent = n + (n === 1 ? " channel selected" : " channels selected");
      }
      function renderPicker() {
        list.replaceChildren();
        var shown = channelsMatching(state.channels, search.value);
        if (!shown.length) list.appendChild(el(doc, "p", "ytm-empty-copy", state.channels.length ? "No channels match \"" + search.value.trim() + "\"." : "Add channels first, then combine them here."));
        shown.forEach(function (channel) {
          var row = el(doc, "label", "ytm-mix-option");
          var box = el(doc, "input"); box.type = "checkbox"; box.checked = Boolean(chosen[channel.handle.toLowerCase()]);
          box.addEventListener("change", function () {
            if (box.checked) chosen[channel.handle.toLowerCase()] = channel.handle;
            else delete chosen[channel.handle.toLowerCase()];
            updateCount();
          });
          var text = el(doc, "span", "ytm-mix-option-text");
          text.appendChild(el(doc, "strong", "", channel.label)); text.appendChild(el(doc, "span", "manage-row-handle", "@" + channel.handle));
          row.appendChild(box); row.appendChild(text); row.appendChild(el(doc, "span", "ytm-badge", channel.category || "Uncategorized"));
          list.appendChild(row);
        });
        updateCount();
      }
      search.addEventListener("input", renderPicker);
      // Enter in the search box filters; it must not submit a half-picked mix.
      search.addEventListener("keydown", function (event) { if (event.key === "Enter") event.preventDefault(); });
      renderPicker();
      var error = el(doc, "div", "ytm-inline-error"); error.setAttribute("role", "alert"); form.appendChild(error);
      var actions = el(doc, "div", "ytm-actions"); actions.appendChild(button(doc, "ytm-btn", "Cancel", function () { state.editor = null; render(); }));
      var save = el(doc, "button", "ytm-btn primary", mix ? "Save mix" : "Create mix"); save.type = "submit"; actions.appendChild(save); form.appendChild(actions);
      form.addEventListener("submit", function (event) {
        event.preventDefault(); if (save.disabled) return;
        var handles = chosenHandles();
        var problem = mixFormProblem({ name: name.value, selected: handles, mixes: state.mixes, exceptId: mix ? mix.id : null });
        if (problem) { error.textContent = problem; return; }
        error.textContent = ""; state.busy = true; save.disabled = true; save.textContent = "Saving…";
        api(mix ? "/api/youtube/mixes/config/" + encodeURIComponent(mix.id) : "/api/youtube/mixes/config", {
          method: mix ? "PUT" : "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: name.value.trim(), handles: handles }),
        }).then(function (result) { sync(result, mix ? "Mix saved." : "Mix created. Pick it from the category menu."); }).catch(function (problem) {
          fail(problem); error.textContent = problem.message || "The mix could not be saved.";
          save.disabled = false; save.textContent = mix ? "Save mix" : "Create mix";
        });
      });
      setTimeout(function () { name.focus(); }, 0);
      return form;
    }
    function renderMixes() {
      var wrap = el(doc, "div", "ytm-panel");
      var toolbar = el(doc, "div", "ytm-mix-toolbar");
      toolbar.appendChild(el(doc, "p", "ytm-section-copy", "Combine channels from any categories into one feed. A channel can be in as many mixes as you like."));
      toolbar.appendChild(button(doc, "ytm-btn primary", "+ New Mix", function () { state.editor = { type: "mix", mix: null }; render(); }));
      wrap.appendChild(toolbar);
      if (state.editor?.type === "mix" && !state.editor.mix) wrap.appendChild(mixForm(null));
      if (!state.mixes.length && state.editor?.type !== "mix") wrap.appendChild(el(doc, "div", "manage-empty", "No mixes yet. Create one to watch hand-picked channels together."));
      state.mixes.forEach(function (mix) {
        if (state.editor?.type === "mix" && state.editor.mix && state.editor.mix.id === mix.id) { wrap.appendChild(mixForm(mix)); return; }
        var row = el(doc, "div", "manage-row ytm-category-row ytm-mix-row"); var text = el(doc, "div", "manage-row-text");
        text.appendChild(el(doc, "strong", "ytm-category-name", mix.name));
        var labels = mix.handles.map(function (handle) {
          var channel = state.channels.filter(function (item) { return item.handle.toLowerCase() === handle.toLowerCase(); })[0];
          return channel ? channel.label : "@" + handle;
        });
        var summary = mix.channelCount + (mix.channelCount === 1 ? " channel" : " channels");
        if (labels.length) summary += " · " + labels.slice(0, 4).join(", ") + (labels.length > 4 ? " +" + (labels.length - 4) + " more" : "");
        text.appendChild(el(doc, "span", "manage-row-meta", summary));
        var actions = el(doc, "div", "ytm-row-actions");
        actions.appendChild(button(doc, "ytm-link-btn", "Edit", function () { state.editor = { type: "mix", mix: mix }; render(); }));
        actions.appendChild(button(doc, "ytm-link-btn danger", "Delete", function () {
          confirmDialog("Delete " + mix.name + "?", "This removes the mix only. Its channels stay tracked in their categories.", "Delete mix", function (control) {
            control.disabled = true; control.textContent = "Deleting…";
            api("/api/youtube/mixes/config/" + encodeURIComponent(mix.id), { method: "DELETE" })
              .then(function (result) { closeConfirmation(false); sync(result, "Mix deleted."); }).catch(function (error) { closeConfirmation(true); fail(error); });
          });
        }));
        row.appendChild(text); row.appendChild(actions); wrap.appendChild(row);
      });
      return wrap;
    }
    function render() {
      if (closed) return;
      if (!state.categories.some(function (category) { return category.id === state.filter; })) state.filter = "all";
      renderTabs(); content.innerHTML = "";
      content.appendChild(state.tab === "channels" ? renderChannels() : state.tab === "mixes" ? renderMixes() : renderCategories());
    }

    close.addEventListener("click", cleanup); overlay.addEventListener("click", function (event) { if (event.target === overlay) cleanup(); }); doc.addEventListener("keydown", onKey, true);
    say("Loading YouTube sources…");
    close.focus();
    fetch("/api/youtube/channels/config", { headers: { Accept: "application/json" } }).then(readJson).then(function (body) {
      if (closed) return;
      state.channels = body.channels || []; state.categories = body.categories || []; state.mixes = body.mixes || []; render(); say(""); close.focus();
      if (body.registry?.loadState === "corrupt") say("The saved source list could not be read; showing defaults.", "error");
    }).catch(function (error) { say(error.message || "Could not load YouTube sources.", "error"); });
  }

  return {
    open: open, normalizeHandle: normalizeHandle, validateHandle: validateHandle,
    validateChannelId: validateChannelId, isDuplicate: isDuplicate,
    findDuplicate: findDuplicate, duplicateMessage: duplicateMessage,
    confirmationMessage: confirmationMessage, categoryDuplicate: categoryDuplicate,
    channelFormProblem: channelFormProblem, emptyChannelsMessage: emptyChannelsMessage,
    defaultCategoryFor: defaultCategoryFor, mixFormProblem: mixFormProblem, channelsMatching: channelsMatching,
    uploadActivity: uploadActivity, sortChannelsByActivity: sortChannelsByActivity, activityLabel: activityLabel,
  };
});
