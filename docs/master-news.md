# Master News and the four news desks

How the Reporter Room's Top 5 / Top 10 is produced, what the four desks are
asked for, who does the research, and what it costs.

Companion documents: [`newsroom-cycles.md`](newsroom-cycles.md) for cycle
identity, idempotency and delivery; [`broadcast-ledger.md`](broadcast-ledger.md)
for receipts; [`reporter-news-log.md`](reporter-news-log.md) for the per-item
news log and human approval.

---

## Baseline (before this change)

| Area | State found |
| --- | --- |
| Four desks | Geopolitics, Economics, Stocks (`markets` key) and Crypto, each one web-search generation (ChatGPT by default; Claude or Grok per desk in Settings → Reporter → Briefing AI), saved in `reporter-generation-log.json` and cached. |
| Crypto desk | The built-in prompt was the **Emerging / Trending Tokens** list. The desk pages and Today's Top 10 already sent a crypto-*news* prompt from the browser (`desk-prompts.js`), but a cron cycle got the token list. |
| Stocks desk | "Global markets" brief (stocks, FX, commodities, bonds, central banks), overlapping Economics. |
| Master News | Built in the browser: desk stories interleaved by their desk rank (#1 of each desk, then #2 of each…) with a headline-token Jaccard dedupe. No importance scoring, nothing stored, every viewer recomputed it. |
| Sources | Desk-level `url_citation` list only; positions dropped, so no story could be tied to a source. |
| Cost | No token, search or cost measurement. Only spend control was the per-desk calendar-day cooldown. |
| ShareClaw status | Panel showed **Online** whenever `/api/newsroom/health` answered — which proves the dashboard is up, not that the agent is connected. |
| Run Now | `deliver: false` (never broadcast). Two tabs could start two manual cycles at once; the reporter's in-flight cache collapsed duplicate desk calls, but two cycle records ran. |

## Pipeline

```text
Geopolitics ─┐
Economics ───┤
Stocks ──────┼─> candidates ─> normalize ─> cross-desk dedupe ─> score ─> Top 10 ─> Top 5 ─> snapshot
Crypto ──────┘
```

`src/services/master-news.js`. Pure string processing over the saved desk
reports: **no AI call and no network call**, so building a snapshot is free,
and the same inputs and weights always give the same snapshot id and order.

1. **Inputs.** The newest generation per desk. A desk more than 48 hours older
   than the newest desk is left out (`staleInputs`). A Crypto entry with no
   `promptId` was written when Crypto was the token list and is not ranked.
2. **Candidates.** Each desk report is split at its numbered headings
   (`**#N 🏦 KICKER — headline**`; the opening "The tape:" line is not a
   story). A story keeps its region kicker (emoji stripped), headline, and its
   bullets sorted by label: `reportedFacts` ("What happened", "The fact",
   "The move", unlabelled lines), `interpretation` ("Why it matters",
   "Why now", "Signal", "Risk", "Watch", "Next", or wording such as
   "could/may/likely") and `marketEffects` ("Assets"). A line joining two
   labels with " · " ("Assets: SPY · Sentiment: 🟢 Bullish") is read as both;
   🟢/🔴/⚪ map to bullish/bearish/neutral. "Source: Reuters" is kept as a
   named source. Collection time is
   the desk's generation time; `publishedAt` / `eventAt` stay `null` because
   the desks do not report them — they are never copied from collection time.
3. **Sources.** A cited source belongs to a story when it is linked inline in
   the story text or its citation annotation points inside the story's
   character range. A citation that cannot be placed stays on the desk
   (`desks[].unattributedSources`) rather than being guessed onto a story.
   Claude and Grok citations carry no positions, so on those desks only inline
   links attach. A publication named in the text but not linked is kept in
   `namedSources` and shown as "Source (unlinked)"; it counts as a known
   outlet (0.5) for reliability, never as a primary source.
4. **Dedupe.** Two candidates are the same event when they share a canonical
   source URL, or when they name the same actors (central bank, country,
   crypto asset, named entities) **and** describe them alike. Wording alone
   never merges: different central banks, different countries, or conflicting
   headline figures ("cuts 25bp" vs "cuts 50bp") keep stories apart. A merged
   story keeps every desk's wording (`variants`), every source (with the desks
   that cited it in `reportedBy`) and the reason it merged (`mergeReasons`).
5. **Score.** Weighted sum of five factors in `[0, 1]` (below).
6. **Rank.** Score, then freshness, then the better desk rank, then desk order,
   then id. Top 10 is the first ten; **Top 5 is the first five of that same
   Top 10**, never a separate ranking.

### Canonical URLs

Lower-case host without `www.`, no fragment, no tracking parameters (`utm_*`
— including the `utm_source=openai` the web search tool appends — `fbclid`,
`gclid`, `ref`, …), sorted query, no trailing slash, `https`.

## Scoring model

Starting weights — **not validated trading-signal weights**. Override with
`MASTER_NEWS_WEIGHTS` (JSON); any override is renormalized to sum to 1 and
stored on the snapshot, and changes the snapshot id.

| Factor | Weight | How it is measured |
| --- | ---: | --- |
| Market impact | 30% | Tier-1 signals (rate decisions, central banks, CPI/payrolls/GDP, tariffs/sanctions, military escalation, chokepoints like Hormuz, defaults, spot-crypto ETF flows) 0.55–0.85; tier-2 (earnings, M&A, regulation, elections, shipping, hacks) 0.35–0.55; otherwise 0.15; +0.1 for a bullish/bearish desk sentiment. |
| Event magnitude | 25% | Largest *move* the text reports — a percentage only counts next to a move verb ("jumps 6%", "up 2.1%"), never a level ("holds at 2.00%") — basis points, USD billions, or words like record/historic/plunge. A "holds / unchanged / in line" headline caps at 0.3 unless a real move is reported. Floor 0.2. |
| Cross-market breadth | 20% | Distinct asset classes the story names (equities, crypto, FX, commodities, rates) ÷ 4. |
| Freshness | 15% | Linear from 1 at the snapshot's reference time to 0 at 48 hours. The reference time is the newest input's generation time — never the wall clock, so a snapshot is reproducible. |
| Source reliability | 10% | The **best** attributed source's tier (official/wire 1.0, established press 0.75, other 0.5), or 0.2 with none. |

**Repetition does not raise importance.** Reliability uses the best source,
not the number of sources, and a story repeated by several desks merges into
one event whose score is computed once. `test/master-news.test.js` pins this.

### Assets

Assets (SPY, QQQ, DIA, BTC, ETH, DXY, EURUSD, USDJPY, GOLD, OIL, US10Y) are
attached only when the story's own text names them, with the matched phrase as
`evidence`. `basis` separates `reported` (named in a heading or reported fact)
from `desk-view` (only in the desk's interpretation or "Assets affected" line —
a possible effect). The UI draws desk-view assets dashed with a `?`. A ticker a
desk lists under "Assets affected" that is not one of the above is kept as
`assetClass: "stated"` and does not count toward breadth.

### Explanation

`whyItMatters` names the two factors that contributed most, the assets the text
names, the desk's own "why it matters" line labelled **Desk view**, other desks
that covered the event, and — when true — that no source was attributed.
`rationale` lists every factor × weight. Nothing in the explanation is
generated by a model.

### Reproducing a ranking

```bash
node scripts/master-news-fixture.js
```

prints the reference fixture (`test/fixtures/master-news-desks.js`) factor by
factor. With the default weights the 50bp Fed cut (reported by Economics and
Stocks, merged on the shared federalreserve.gov URL) ranks first at 0.915:
tier-1 impact, a 50bp move, four asset classes, fresh, official source. The
Hormuz tanker strike ranks second (0.6725): high impact and a 6% Brent move,
but one asset class and 12 hours older. The ECB **hold** ranks fourth (0.56)
despite a tier-1 central-bank signal, because a decision that changed nothing
is capped on magnitude.

## Storage and API

`<DATA_DIR>/master-news-snapshots.json`, locked and atomically written like the
other stores, failing closed on an unreadable file; 60 snapshots kept.

| Field | Meaning |
| --- | --- |
| `id` | `mns_<hash(rankingVersion, inputs, weights)>` — the same ranking is stored once |
| `rankingVersion` | `master-news/1.0.0` |
| `weights` | the normalized weights used |
| `asOf`, `reportDate`, `timezone` | reference time and its America/Vancouver reporting day |
| `inputs` | `{ section, generatedAt, cycleId, model, contentHash }` per desk |
| `inputIds` | every candidate id |
| `counts` | desks used, candidates, duplicates merged, unique stories, sources |
| `stories` | the ranked Top 10 with factors, evidence, rationale, sources, variants |
| `top10`, `top5` | story ids |
| `generatedAt` | when this snapshot was first stored |
| `aiCalls` | always `0` |

Snapshots are rebuilt after a desk generates (studio Generate, a newsroom
cycle, a log import) and, if the inputs changed, on the next read. Rebuilding
is free and idempotent.

| Method | Path | Guard | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/daily-report/master` | site access | current snapshot |
| `GET` | `/api/daily-report/master/history` | site access | stored snapshot summaries |
| `GET` | `/api/daily-report/master/:id` | site access | one stored snapshot |
| `GET` | `/api/daily-report/usage` | site access | today's measured provider usage |

`GET /api/newsroom/health` additionally carries `usage` and `masterNews`
(snapshot id, version, `asOf`, counts) — counts only, no report text.

**Master News is never broadcast.** No route sends it, and automatic
publication of a Master News briefing needs a separate, explicit decision.

## The four desks

| Desk | Key | Prompt id | Brief |
| --- | --- | --- | --- |
| Geopolitics | `geopolitics` | `geopolitics/v1` | unchanged |
| Economics | `economics` | `economics/v1` | unchanged |
| Stocks | `markets` | `markets/v2` | now equities-focused: indices, earnings, company events, sector moves; macro only as the reason stocks moved |
| Crypto | `crypto` | `crypto-news/v1` | now crypto **news**: BTC/ETH, regulation, ETFs and institutions, exchanges/stablecoins/security — explicitly not token discovery |
| Emerging Tokens | `tokens` | `tokens/v1` | the former built-in Crypto prompt, unchanged; backend section only |

The built-in Crypto prompt now matches the crypto-news prompt the website
already sends (`public/assets/js/desk-prompts.js`), so a cron run and a page
run answer the same brief. Stocks and Crypto publish fewer than ten items
rather than padding. All prompts keep the house format Today's Top 10 parses.
`tokens` is stored and served like a section but is not a desk: no cycle
expects it, no broadcast category carries it, Master News never ranks it, and
generating it does not re-arm the broadcast gate. `/emerging-markets.html`
already redirects to the briefings pages, so the Reporter Room has no tokens
tab; `POST /api/daily-report/generate` with `section: "tokens"` makes one, and
until then the section falls back to the newest token list written under
`crypto` before prompt ids existed.

Every new generation records `promptId`, citations with their
`startIndex`/`endIndex`, and `usage`.

## Research ownership: ReporterService vs ShareClaw

**Decision: ReporterService stays the one research engine for every scheduled
and manual cycle. No ShareClaw research path was built.**

What the repository shows about ShareClaw/ShareBot67/OpenClaw:

- It is a **consumer** of this app, not a research engine: it writes broadcast
  ledger receipts (`/api/broadcast-ledger`), logs verified items to the
  reporter news log (`/api/reporter-news/intake`), and Agent Office reads
  `/api/newsroom/health` server-to-server.
- No agent gateway URL, model route or research API is configured here (see
  [`newsroom-401-verification.md`](newsroom-401-verification.md)). The
  external cron that calls `POST /api/newsroom/cycles/run` lives outside the
  repository and could not be inspected.
- The only way this app can verify the agent is the optional
  `NEWSROOM_AGENT_PREFLIGHT_URL` identity check, which is unset by default.

So a ShareClaw research path could neither be verified nor measured from here,
and the brief says not to build a speculative one. What was done instead:

- **One engine per run.** Every cycle generates through
  `ReporterService.generateReport`, whose calendar-day cooldown makes a desk
  generate at most once per refresh window; a second engine would duplicate
  exactly the searches and summaries this prevents.
- **Truthful status.** The panel now shows *Reporter backend* and *ShareClaw
  agent* separately. The agent reads **Verified** only when the last
  preflight's `external-agent-route` check passed; otherwise **Unverified**
  (or **Failed**), and the header dot is amber, not green.
- **Measurement first.** Usage and cost are now recorded per generation, which
  is the baseline any future ShareClaw comparison needs.

To revisit: give ShareClaw a read-only identity endpoint, set
`NEWSROOM_AGENT_PREFLIGHT_URL`, measure its cost per desk against the numbers
below, and switch the cycle's engine only if it is cheaper or more reliable.

## Cost measurement

Each paid generation stores `usage` — `inputTokens`, `outputTokens`,
`totalTokens` and `webSearchCalls` as the provider reported them (Responses
API `usage` and `web_search_call` items for ChatGPT and Grok; Messages API
`usage`, summed over continuation turns, and `server_tool_use` for Claude). A
refusal retry counts both paid attempts — plus `estimatedCostUsd` when unit prices are
configured (`REPORTER_PRICE_*`). Prices are deliberately not hardcoded: a stale
constant would report a confident wrong number, so without prices the estimate
is `null` and the UI says "cost n/a". `GET /api/daily-report/usage` sums today
(America/Vancouver).

Steady-state cost per day with one scheduled cycle: **at most four paid
generations** (one per desk, enforced by the cooldown), plus one for Emerging
Tokens when someone asks for it. Master News adds **zero**. Page views add
zero.

### Budget

`REPORTER_DAILY_GENERATION_LIMIT` and `REPORTER_DAILY_BUDGET_USD` cap paid
generations per America/Vancouver day (`0` = off, the default, so production
behaviour is unchanged until set). They are checked only after the cooldown
decides a new call is needed, so reusing a saved desk is never blocked. A
refusal returns the saved report with `budgetExceeded: true`, makes no provider
call, and a cycle records it as `budget_exceeded`, non-retryable.

## Scheduling

Nothing here schedules anything; the external cron still calls
`POST /api/newsroom/cycles/run`, and production schedules are unchanged. What
changed around it:

- A **manual** Run Now refuses to start while another cycle is active (not
  stale) and returns `skipped: "another-cycle-running"`, so two tabs cannot fan
  the desks out twice. Scheduled runs are not gated this way — a cron slot
  still gets its own record — and reuse today's desks through the cooldown.
- Run Now still passes `deliver: false`. The UI now distinguishes
  *Generated and saved n/4 desks*, *Partially completed*, *already running* and
  failure — and always says nothing was broadcast.

## Known gaps

- **Publication and event times** are not reported by the desks, so
  `publishedAt`/`eventAt` are `null` and freshness uses collection time.
  Getting them means asking each desk for a per-story source/date line, which
  changes the Telegram text — a product decision.
- **Desk cooldown day** is still the server's local calendar day (UTC on
  Railway). The Master News reporting day, usage and the budget use
  America/Vancouver. Moving the cooldown changes when paid regeneration
  unlocks, so it was left for an explicit decision.
- **Weights are unvalidated.** They are evaluated only against the fixture.
  Tune them with real snapshots before relying on the order.
- **Entity matching is a fixed list** plus capitalized phrases. An event
  described with no shared named actor across desks will not merge; two
  different events sharing actors and wording could. Merges carry their reason
  so either case is auditable.
- **Pricing is one set of prices.** `REPORTER_PRICE_*` applies to whichever
  provider wrote a desk; with desks on different providers the dollar estimate
  is approximate. Token counts are exact either way.
- **Today's Top 10** (`/top-news.html`) is a separate feature that still
  interleaves Economics, Stocks and Crypto by desk rank. It was left alone; it
  could read the Master News snapshot instead in a follow-up.
- **Telegram content for Stocks and Crypto changes** with the new briefs
  (equities-focused; crypto news instead of tokens). Routing, topics, receipts
  and idempotency are unchanged.
