"use strict";

// Market session pill in the Overview v2 header.
//
// The same status Main Hub's Daily Dashboard shows on its hero: which session
// is on the clock and whether the market is open. The hours come from
// trading-sessions.js, which /api/market-session loads too, so the two pages
// cannot disagree. It is clock arithmetic, so it needs no network and is
// redrawn every half minute.
//
// Clicking the pill opens a panel with each session's hours (UTC and the
// viewer's local time) and how long until it closes, or opens again. A session
// within an hour of its close is flagged as closing soon.

(function () {
  const pill = document.getElementById("ov2-session");
  if (!pill || !window.MarketSessions) return;
  const Sessions = window.MarketSessions;

  const wrap = document.getElementById("ov2-session-wrap");
  const panel = document.getElementById("ov2-session-panel");
  const nameEl = pill.querySelector(".ov2-session-name");
  const whenEl = pill.querySelector(".ov2-session-when");
  const listEl = panel && panel.querySelector("[data-session-list]");
  const weekEl = panel && panel.querySelector("[data-session-week]");
  const tzEl = panel && panel.querySelector("[data-session-localtz]");

  const HOUR = 3600000;
  const CLOSING_SOON_MS = HOUR;

  // The forex week opens Sunday 22:00 UTC and closes Friday 22:00 UTC.
  function nextWeekBoundary(now, open) {
    const target = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 22));
    const wantDay = open ? 5 : 0; // open → next close (Fri), closed → next open (Sun)
    let ahead = (wantDay - now.getUTCDay() + 7) % 7;
    if (ahead === 0 && now >= target) ahead = 7;
    target.setUTCDate(target.getUTCDate() + ahead);
    return target;
  }

  function span(ms) {
    const mins = Math.max(0, Math.round(ms / 60000));
    const d = Math.floor(mins / 1440);
    const h = Math.floor((mins % 1440) / 60);
    const m = mins % 60;
    if (d) return `${d}d ${h}h`;
    if (h) return `${h}h ${m}m`;
    return `${m}m`;
  }

  // A session is trading when its window is open and the forex week is too
  // (Sydney's 22:00 Friday open, for one, never happens).
  function sessionOpenAt(session, date) {
    const day = date.getUTCDay();
    const hour = date.getUTCHours() + date.getUTCMinutes() / 60;
    return !Sessions.isWeekendClose(day, hour) && Sessions.inSessionWindow(hour, session.open, session.close);
  }

  // Every session and weekend boundary falls on a whole UTC hour, so the next
  // change of state is found by stepping hour by hour (at most a weekend and a day).
  function nextChange(session, now, openNow) {
    const t = new Date(now.getTime());
    t.setUTCMinutes(0, 0, 0);
    for (let i = 0; i < 24 * 8; i += 1) {
      t.setTime(t.getTime() + HOUR);
      if (sessionOpenAt(session, t) !== openNow) return new Date(t.getTime());
    }
    return null;
  }

  const pad = (n) => String(n).padStart(2, "0");
  const utcHour = (h) => `${pad(h)}:00`;
  const localFmt = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
  const localDayFmt = new Intl.DateTimeFormat(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" });

  // The local clock time of a UTC hour today (DST-correct for today's date).
  function localHour(h, now) {
    return localFmt.format(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), h)));
  }

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  }

  function renderPanel(now, session) {
    if (!listEl) return;
    listEl.replaceChildren(
      ...Sessions.TRADING_SESSIONS.map((s) => {
        const open = sessionOpenAt(s, now);
        const change = nextChange(s, now, open);
        const left = change ? change - now : null;
        const soon = open && left != null && left <= CLOSING_SOON_MS;
        const state = open ? (soon ? "is-closing" : "is-open") : "is-closed";

        const row = el("li", `ov2-session-row ${state}`);
        row.append(el("span", "ov2-session-dot", null));
        row.firstChild.setAttribute("aria-hidden", "true");

        const main = el("span", "ov2-session-row-main");
        main.append(el("span", "ov2-session-row-name", s.name));
        const hours = el("span", "ov2-session-row-hours");
        hours.append(
          el("span", null, `${utcHour(s.open)}–${utcHour(s.close)} UTC`),
          el("span", "ov2-session-row-local", `${localHour(s.open, now)}–${localHour(s.close, now)}`),
        );
        main.append(hours);

        const status = el("span", "ov2-session-row-status");
        status.append(el("span", "ov2-session-row-state", open ? (soon ? "Closing soon" : "Open") : "Closed"));
        if (change) {
          const verb = open ? "Closes" : "Opens";
          const when = el("span", "ov2-session-row-when", `${verb} in ${span(left)}`);
          when.title = `${verb} ${localDayFmt.format(change)} (${change.toUTCString().slice(0, 22)} UTC)`;
          status.append(when);
        }

        row.append(main, status);
        return row;
      }),
    );

    if (weekEl) {
      const boundary = nextWeekBoundary(now, session.open);
      weekEl.textContent = session.open
        ? `Forex week closes Fri 22:00 UTC (${localDayFmt.format(boundary)}) · in ${span(boundary - now)}`
        : `Forex week opens Sun 22:00 UTC (${localDayFmt.format(boundary)}) · in ${span(boundary - now)}`;
    }
  }

  function render() {
    const now = new Date();
    const session = Sessions.describeSession(now);
    const boundary = nextWeekBoundary(now, session.open);

    pill.classList.toggle("is-open", session.open);
    pill.hidden = false;
    nameEl.textContent = session.open
      ? session.label
      : "Markets closed";
    whenEl.textContent = session.open
      ? `Open now · week closes in ${span(boundary - now)}`
      : `Weekend · opens in ${span(boundary - now)}`;
    pill.title = `${session.label}. Click for session hours and closing times.`;

    if (panel && !panel.hidden) renderPanel(now, session);
  }

  function setOpen(open) {
    if (!panel) return;
    panel.hidden = !open;
    pill.setAttribute("aria-expanded", String(open));
    if (open) render();
  }

  if (panel) {
    if (tzEl) {
      try {
        tzEl.textContent = Intl.DateTimeFormat().resolvedOptions().timeZone || "your time";
      } catch (_) { /* keep the default label */ }
    }
    pill.addEventListener("click", () => setOpen(panel.hidden));
    document.addEventListener("click", (event) => {
      if (!panel.hidden && wrap && !wrap.contains(event.target)) setOpen(false);
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !panel.hidden) {
        setOpen(false);
        pill.focus();
      }
    });
  }

  render();
  setInterval(render, 30000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) render(); });
})();
