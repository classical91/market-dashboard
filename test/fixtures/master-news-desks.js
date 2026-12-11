"use strict";

/**
 * Representative desk generations for the Master News engine.
 *
 * Shaped exactly like reporter generation-log entries. Written to exercise the
 * cases the ranking has to get right: the same Fed decision reported by two
 * desks (with a shared wire URL), a similar-looking "holds rates" headline
 * from a different central bank, a low-impact local story, and a story with
 * no source. `test/master-news.test.js` pins the order this produces, and
 * `node scripts/master-news-fixture.js` prints the full rationale.
 */

const AT = "2026-10-19T14:00:00.000Z";
const EARLIER = "2026-10-19T02:00:00.000Z";

const generations = [
  {
    section: "geopolitics",
    generatedAt: EARLIER,
    cycleId: "cyc_fixture",
    model: "fixture",
    promptId: "geopolitics/v1",
    content: `🗓️🌍 MONDAY, OCTOBER 19, 2026
TOP 10 GEOPOLITICAL DEVELOPMENTS BRIEF

**#1 MIDDLE EAST — Missile strikes hit tanker in Strait of Hormuz; Brent jumps 6%**
- Two tankers were struck overnight, according to the shipping authority ([reuters.com](https://www.reuters.com/world/middle-east/tankers-struck-hormuz-2026-10-19/?utm_source=openai)).
- Why it matters: roughly a fifth of global oil passes the strait; insurers may pause cover.
- What to watch: naval escort announcements.

**#2 EUROPE — Town council in Ghent approves new cycling lanes**
- The council voted 31-4 for the plan.
- Why it matters: limited international significance.`,
    sources: [
      { url: "https://www.reuters.com/world/middle-east/tankers-struck-hormuz-2026-10-19/?utm_source=openai", title: "Tankers struck near Hormuz" },
    ],
  },
  {
    section: "economics",
    generatedAt: AT,
    cycleId: "cyc_fixture",
    model: "fixture",
    promptId: "economics/v1",
    content: `💹 TOP 10 GLOBAL ECONOMIC DEVELOPMENTS BRIEF 💹

**#1 UNITED STATES — Federal Reserve cuts rates by 50bp in surprise move**
- FOMC lowered the target range to 3.75%-4.00% ([federalreserve.gov](https://www.federalreserve.gov/newsevents/pressreleases/monetary20261019a.htm)).
- Treasury yields fell and the dollar index dropped.
- Why it matters: the largest cut since 2020 could lift equities and gold.

**#2 EUROZONE — ECB holds rates at 2.00%**
- The ECB kept its deposit rate unchanged ([ecb.europa.eu](https://www.ecb.europa.eu/press/pr/date/2026/html/ecb.mp261019.en.html)).
- Why it matters: euro may stay range-bound.`,
    sources: [
      { url: "https://www.federalreserve.gov/newsevents/pressreleases/monetary20261019a.htm", title: "FOMC statement" },
      { url: "https://www.ecb.europa.eu/press/pr/date/2026/html/ecb.mp261019.en.html", title: "ECB decision" },
    ],
  },
  {
    section: "markets",
    generatedAt: AT,
    cycleId: "cyc_fixture",
    model: "fixture",
    promptId: "markets/v2",
    content: `🗓️ MONDAY, OCTOBER 19, 2026

**#1 Fed cuts 50bp; S&P 500 and Nasdaq rally**
- Why it matters: the Federal Reserve's 50bp cut sent the S&P 500 up 2.1% ([federalreserve.gov](https://www.federalreserve.gov/newsevents/pressreleases/monetary20261019a.htm)).
- Assets affected: SPY, QQQ, US10Y
- Sentiment: Bullish

**#2 Acme Widgets reports quarterly results in line**
- Assets affected: ACME
- Sentiment: Neutral`,
    sources: [
      { url: "https://federalreserve.gov/newsevents/pressreleases/monetary20261019a.htm#statement", title: "FOMC statement" },
    ],
  },
  {
    section: "crypto",
    generatedAt: AT,
    cycleId: "cyc_fixture",
    model: "fixture",
    promptId: "crypto-news/v1",
    content: `**#1 GLOBAL — Bitcoin climbs 4% after Fed cut as spot bitcoin ETF inflows hit $1.2 billion**
- Spot bitcoin ETF inflows reached $1.2 billion on the day ([coindesk.com](https://www.coindesk.com/markets/2026/10/19/bitcoin-etf-inflows/)).
- Why it matters: institutional demand could extend the rally.

**#2 GLOBAL — Small DeFi protocol pauses deposits**
- No source was given for this item.`,
    sources: [
      { url: "https://www.coindesk.com/markets/2026/10/19/bitcoin-etf-inflows/", title: "Bitcoin ETF inflows" },
    ],
  },
];

module.exports = { generations, AT, EARLIER };
