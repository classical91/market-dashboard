"use strict";

const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

function read(relativePath) {
  return fs.readFileSync(path.join(__dirname, "..", relativePath), "utf8");
}

const LAB_PAGES = [
  "public/trading-lab.html",
  "public/trading-lab-backtest.html",
  "public/trading-lab-trades.html",
  "public/trading-lab-market.html",
];

test("Backtest Lab is strategy-account first and has no active legacy selector", () => {
  const html = read("public/trading-lab.html");
  const js = read("public/assets/js/trading-lab.js");

  assert.doesNotMatch(html, /Portfolio Book/i);
  assert.doesNotMatch(html, /id=["']tl-book["']/i);
  assert.doesNotMatch(js, /bookSelect/);
  assert.match(js, /data-strategy=/);
  assert.match(js, /data\.accounts/);
});

test("the archived ledgers are still readable, on the page that now owns them", () => {
  // Legacy Paper History moved to Signal Diagnostics — it serves no demo
  // account. The guarantee that it stays readable and read-only did not move
  // with it by accident, so it is asserted where the content now lives.
  const html = read("public/signal-diagnostics.html");
  const js = read("public/assets/js/signal-diagnostics.js");

  assert.match(html, /Legacy Paper History/i);
  assert.match(html, /read-only/i);
  assert.match(js, /data\.legacyBooks/);
  // And it is gone from the Lab rather than duplicated across both pages.
  for (const page of LAB_PAGES) assert.doesNotMatch(read(page), /Legacy Paper History/i, page);
});

test("no page offers an unattributed persistent trade action", () => {
  // The property is about both pages now: the Decision Engine candidates table
  // moved to Signal Diagnostics, and neither page may offer a way to turn one
  // of those plans into a persistent trade.
  for (const file of ["public/assets/js/trading-lab.js", "public/assets/js/signal-diagnostics.js"]) {
    assert.doesNotMatch(read(file), /Paper trade/, file);
    assert.doesNotMatch(read(file), /candidate-trade/, file);
  }

  // And the reason is stated where the candidates are shown.
  assert.match(read("public/signal-diagnostics.html"), /unattributed, non-persistent analysis context/i);
  assert.match(read("public/assets/js/signal-diagnostics.js"), /Research only/);
});

test("the Lab is renamed and points at where the moved panels went", () => {
  const html = read("public/trading-lab.html");

  assert.match(html, /Backtest Lab/);
  assert.doesNotMatch(html, /&#129514; Trading Lab/);
  assert.match(read("public/assets/js/sidebar.js"), /label: "Trading Lab Backtest"/);
  const sidebar = read("public/assets/js/sidebar.js");
  const trades = sidebar.slice(
    sidebar.indexOf('label: "My Trades"'),
    sidebar.indexOf('label: "TradeHunter"'),
  );
  assert.match(trades, /href: "\/trading-lab\.html", label: "Trading Lab Backtest"/);
  const aiAnalysis = sidebar.slice(
    sidebar.indexOf('label: "AI Analysis"'),
    sidebar.indexOf('label: "Reporter"'),
  );
  assert.doesNotMatch(aiAnalysis, /label: "Trading"/);

  // The CARDS are gone from the Lab. Checked as card titles rather than as bare
  // phrases: the regime note legitimately explains that the live scanner
  // decides its own eligibility, and banning the words would forbid the
  // sentence that says these systems are separate.
  for (const page of LAB_PAGES) {
    const labHtml = read(page);
    for (const title of ["Decision Engine Candidates", "Signal Bot Would-Have-Traded", "Live Scanner"]) {
      assert.ok(
        !labHtml.includes(`<div class="de-card-title">${title}</div>`),
        `the ${title} card is still on ${page}`,
      );
    }
    // And their mount points went with them.
    for (const id of ["tl-candidates-tbody", "tl-signal-actions-tbody", "tl-scanner", "tl-legacy-books"]) {
      assert.ok(!labHtml.includes(id), `${id} is orphaned on ${page}`);
    }
  }
  // ...and reachable rather than simply deleted.
  assert.match(read("public/assets/js/lab-nav.js"), /signal-diagnostics\.html/);
});

test("Signal Diagnostics is reachable from the sidebar under the screeners", () => {
  const sidebar = read("public/assets/js/sidebar.js");
  const screener = sidebar.indexOf('/directional-bias.html');
  const diagnostics = sidebar.indexOf('/signal-diagnostics.html');

  assert.ok(screener > -1, "Directional Bias is not in the sidebar");
  assert.ok(diagnostics > -1, "the page is not in the sidebar");
  assert.ok(diagnostics > screener, "it should sit below the screeners");
});

test("the Lab is split into pages and every panel lives on exactly one of them", () => {
  const nav = read("public/assets/js/lab-nav.js");
  for (const page of [...LAB_PAGES, "public/signal-diagnostics.html"]) {
    const html = read(page);
    assert.ok(nav.includes(`"${page.replace("public", "")}"`), `${page} is missing from the Lab menu`);
    assert.match(html, /id="lab-bar"/, `${page} has no Lab menu`);
    assert.match(html, /assets\/js\/lab-nav\.js/, page);
  }

  // Splitting must not lose a panel, and must not put one in two places.
  const home = {
    "tl-profile-summary": "trading-lab.html",
    "tl-strategy-accounts": "trading-lab.html",
    "tl-activity-shell": "trading-lab.html",
    "tl-metrics": "trading-lab.html",
    "tl-bt-result": "trading-lab-backtest.html",
    "tl-bt-compare-result": "trading-lab-backtest.html",
    "tl-mark-btn": "trading-lab-trades.html",
    "tl-positions-tbody": "trading-lab-trades.html",
    "tl-history-tbody": "trading-lab-trades.html",
    "tl-regime": "trading-lab-market.html",
    "tl-regime-matrix": "trading-lab-market.html",
  };
  for (const [id, page] of Object.entries(home)) {
    const owners = LAB_PAGES.filter((file) => read(file).includes(`id="${id}"`));
    assert.deepStrictEqual(owners, [`public/${page}`], id);
  }
});

test("Backtest and Trades share one chart, and the profile switcher is on every Lab page", () => {
  assert.match(read("public/trading-lab-backtest.html"), /id="lab-chart" data-mode="backtest"/);
  assert.match(read("public/trading-lab-trades.html"), /id="lab-chart" data-mode="paper"/);
  // The chart's markup has one source, so the two pages cannot drift apart.
  for (const page of LAB_PAGES) {
    assert.doesNotMatch(read(page), /id="lc-/, page);
    assert.match(read(page), /id="lab-bar" data-profiles/, page);
  }
  // Diagnostics is not about a profile, so it offers no switcher.
  assert.doesNotMatch(read("public/signal-diagnostics.html"), /data-profiles/);
});

test("the sidebar keeps one Backtest Lab entry, active on all of its pages", () => {
  const sidebar = read("public/assets/js/sidebar.js");
  assert.doesNotMatch(sidebar, /href: "\/trading-lab-/);
  const rule = sidebar.match(/if \((\/.*?\/)\.test\(path\)\) return "\/trading-lab\.html"/);
  assert.ok(rule, "the split pages do not map to the Lab entry");
  const pattern = new RegExp(rule[1].slice(1, -1));
  for (const page of LAB_PAGES.slice(1)) assert.match(page.replace("public", ""), pattern);
});

test("the Lab offers the timeframes the screener can actually fetch", () => {
  const html = read("public/assets/js/lab-chart.js");
  const { INTERVAL_MAP } = require("../src/services/signal-screener");

  // Every interval the backtest selector offers must be one the candle source
  // can serve — an option that 400s is worse than an absent one.
  const offered = [...html.matchAll(/<option value="([^"]+)"[^>]*>[^<]*<\/option>/g)]
    .map((m) => m[1])
    .filter((value) => /^\d+[mhDW]$/.test(value));
  for (const interval of offered) {
    assert.ok(INTERVAL_MAP[interval], `the UI offers "${interval}" but the screener cannot fetch it`);
  }
  // And the widening actually happened.
  assert.match(html, /value="1m"/);
  assert.match(html, /value="15m"/);
  assert.match(html, /value="1W"/);
});

test("strategy cards separate research status from live demo state and expose Account Activity", () => {
  const html = read("public/trading-lab.html");
  const js = read("public/assets/js/trading-lab.js");
  const css = read("public/assets/styles/trading-lab.css");

  assert.match(html, /Research status and demo trading state are separate/i);
  assert.match(html, /id="tl-activity-shell"/);
  assert.match(js, /Research: /);
  assert.match(js, /LIVE DEMO: /);
  assert.match(js, /What is it doing\?/);
  assert.match(js, /Current intent/i);
  assert.match(js, /Decision Pipeline/i);
  assert.match(js, /How this strategy trades/i);
  assert.match(js, /Recent Activity/i);
  assert.match(js, /setInterval/);
  assert.match(css, /tl-activity-panel/);
  assert.match(css, /prefers-reduced-motion/);
});

test("every strategy card renders a description sourced from metadata", () => {
  const js = read("public/assets/js/trading-lab.js");
  const css = read("public/assets/styles/trading-lab.css");
  const { listStrategyAccounts } = require("../src/services/trading/strategy-accounts");

  // Rendered from the account payload, not composed in the dashboard.
  assert.match(js, /account\.shortDescription/);
  assert.match(js, /tl-acct-desc/);
  assert.match(css, /\.tl-acct-desc/);

  // Every account the page will be handed actually carries the field, so
  // "renders a description" is true for all five rather than for the one
  // someone happened to check.
  for (const account of listStrategyAccounts()) {
    assert.ok(account.shortDescription, `${account.id} would render an empty description`);
  }

  // Escaped like every other value on the card.
  assert.match(js, /escapeHtml\(account\.shortDescription\)/);
});

test("the card description stays separate from Current intent", () => {
  const js = read("public/assets/js/trading-lab.js");

  // Two different sources: one static metadata field, one live runner field.
  assert.match(js, /account\.shortDescription/);
  assert.match(js, /runner\.currentIntent/);
  assert.match(js, /Current intent/i);
  // The description must not be fed from runner state, which changes per tick.
  assert.doesNotMatch(js, /intent\.(title|summary)\s*\|\|\s*account\.shortDescription/);
  assert.doesNotMatch(js, /account\.shortDescription\s*\|\|\s*intent\./);
});

test("the detailed rule inspector is unchanged", () => {
  const html = read("public/trading-lab.html");
  const js = read("public/assets/js/trading-lab.js");

  // The short card line is an addition, not a replacement for the full
  // breakdown behind "What is it doing?".
  assert.match(js, /What is it doing\?/);
  assert.match(js, /How this strategy trades/i);
  for (const section of ["Purpose", "Looks For", "Long Entry", "Short Entry", "Trend Filter", "Stop", "Target", "Position Sizing"]) {
    assert.match(js, new RegExp(section.replace(/ /g, "\\s*"), "i"), `${section} row is missing`);
  }
  assert.match(html, /id="tl-activity-shell"/);
});

test("card descriptions are bounded in metadata rather than clipped in JavaScript", () => {
  const js = read("public/assets/js/trading-lab.js");
  const css = read("public/assets/styles/trading-lab.css");

  // No substring/slice/ellipsis applied to the description in the renderer —
  // a clipped sentence loses its qualifying clause and misdescribes the rules.
  assert.doesNotMatch(js, /shortDescription[^\n]*\.(slice|substr|substring)\(/);
  // Line clamping is a display safety net only.
  assert.match(css, /-webkit-line-clamp/);
});

test("the card clamp cannot clip a valid description", () => {
  const css = read("public/assets/styles/trading-lab.css");
  const { listStrategyAccounts } = require("../src/services/trading/strategy-accounts");

  // A two-line clamp clipped BananaGun's "Not candle-based." and Donchian's
  // "price channel." — the qualifying clause sits at the end and is the first
  // thing lost, turning a correct description into a confident half-sentence.
  const clamp = css.match(/\.tl-acct-desc[^}]*-webkit-line-clamp:\s*(\d+)/s);
  assert.ok(clamp, "the description needs a line-clamp safety net");
  assert.ok(Number(clamp[1]) >= 3, "three lines, or the longest valid description clips");

  // And no tighter override at a wider breakpoint, which is how the clipping
  // got in the first time.
  const overrides = css.match(/\.tl-acct-desc\s*\{\s*-webkit-line-clamp:\s*(\d+)/g) || [];
  for (const rule of overrides) {
    assert.ok(Number(rule.match(/(\d+)/)[1]) >= 3, `a breakpoint tightens the clamp: ${rule}`);
  }

  // The metadata bound and the clamp have to agree: 140 chars must fit.
  for (const account of listStrategyAccounts()) {
    assert.ok(account.shortDescription.length <= 140, account.id);
  }
});

test("the dashboard observes autonomous experiments and cannot alter them", () => {
  const js = read("public/assets/js/trading-lab.js");
  const css = read("public/assets/styles/trading-lab.css");

  // A runner-owned position gets a tag, not a Close button.
  assert.match(js, /autonomousOwner/);
  assert.match(js, /tl-autonomous-tag/);
  assert.match(css, /\.tl-autonomous-tag/);

  // Mark to market is disabled for an autonomous account rather than left to
  // bounce off the API guard.
  assert.match(js, /syncAutonomousControls/);
  assert.match(js, /markBtn\.disabled = locked/);
  assert.match(js, /LIVE DEMO — AUTONOMOUS/);
  assert.match(css, /\.tl-autonomous-banner/);
});

test("everything needed to inspect an autonomous account stays visible", () => {
  const html = read("public/trading-lab.html");
  const js = read("public/assets/js/trading-lab.js");

  // Locking the controls must not have removed the observation surface.
  assert.match(js, /Current intent/i);
  assert.match(js, /Decision Pipeline/i);
  assert.match(js, /How this strategy trades/i);
  assert.match(js, /Recent Activity/i);
  assert.match(js, /account\.shortDescription/);
  assert.match(js, /What is it doing\?/);
  assert.match(js, /Equity/);
  assert.match(html, /id="tl-activity-shell"/);
});

test("strategy-specific options are sent only to a single-strategy backtest", () => {
  const js = read("public/assets/js/trading-lab.js");
  const compareStart = js.indexOf('btCompareBtn.addEventListener("click"');
  const singleStart = js.indexOf('btRunBtn.addEventListener("click"');
  const compare = js.slice(compareStart, singleStart);
  const single = js.slice(singleStart, js.indexOf("if (regimeBtn)", singleStart));

  assert.ok(compareStart >= 0 && singleStart > compareStart);
  assert.doesNotMatch(compare, /options:\s*selectedOptions\(\)/);
  assert.match(single, /options:\s*selectedOptions\(\)/);
});

test("every candle-backtest account offers a Pine Script copy action", () => {
  const js = read("public/assets/js/trading-lab.js");
  assert.match(js, /account\.supportsBacktest/);
  assert.match(js, /data-copy-pine/);
  assert.match(js, /Copy Pine Script/);
  assert.match(js, /fetch\("\/pine\/"/);
  assert.match(js, /navigator\.clipboard\.writeText/);
});

test("a card opens its account's chart, with the strategy explained and its script below", () => {
  const js = read("public/assets/js/trading-lab.js");
  assert.match(js, /window\.location\.href = "\/trading-lab-trades\.html\?strategy="/);
  assert.match(js, /renderStrategyGuide\(detail\)/);
  assert.match(read("public/trading-lab-trades.html"), /id="tl-strategy-guide"/);
});

test("zero trades can never be confused with a dead runner", () => {
  const js = read("public/assets/js/trading-lab.js");
  const css = read("public/assets/styles/trading-lab.css");

  // Every one of the six numbers is on the card. Without them an account that
  // has processed a thousand candles and found no setup renders exactly like
  // one whose runner never started.
  for (const label of ["Markets", "Candles", "Signals", "Trades", "Blocked by risk", "Errors"]) {
    assert.ok(js.includes(`panelStat("${label}"`), `the status panel is missing ${label}`);
  }
  assert.match(js, /counters\.candlesProcessed/);
  assert.match(js, /counters\.signalsGenerated/);
  assert.match(js, /counters\.signalsBlockedByRisk/);
  assert.match(js, /counters\.executionErrors/);

  // A refused signal is shown with its reason, not swallowed.
  assert.match(js, /lastRefusedSignal/);
  assert.match(js, /Last refused/);
  // And a partly-broken account says so rather than reading healthy because
  // nineteen of twenty markets are fine.
  assert.match(js, /runnersErrored/);

  assert.match(css, /\.tl-acct-panel/);
  assert.match(css, /\.tl-acct-stat/);
  assert.match(css, /\.tl-acct-refused/);
  // Numbers must not clip: the label is what yields when space runs out.
  assert.match(css, /\.tl-acct-stat strong[^}]*flex:\s*none/s);
});
