# Market Dashboard

On-demand FarmClaw news: Today's Top 10 now has a **Request News Batch** panel.
It creates a durable Top 10 ticket for Penny to assign to FarmClaw; review and
approval still happen in FarmBot. Set `NEWS_BATCH_AGENT_OFFICE_URL` (HTTPS) and
`NEWS_BATCH_SERVICE_TOKEN` (a dedicated 32+ character token shared only with Agent
Office), plus the existing `FARMBOT_NEWS_API_URL`, `FARMBOT_NEWS_READER_TOKEN` and
`FARMBOT_NEWS_APPROVAL_BASE_URL`. This path does not need the dashboard's OpenAI
or FarmBot preparer credentials. Keep `DATA_DIR` on persistent storage. See
[setup, recovery and approval boundaries](docs/news-batch-requests.md).

Market Dashboard is a Node.js/Express market intelligence workspace. It serves static dashboard pages from `public/` and exposes API routes under `/api/*` for overview data, on-chain analytics, YouTube channel intelligence, Telegram/reporting workflows, and health checks.

The app is intentionally lightweight: no bundler, no frontend framework, and no TypeScript migration yet. Frontend behavior is vanilla JavaScript with shared UI helpers and CSS primitives.

## Tech Stack

- Runtime: Node.js 18+
- Server: Express 4
- Config: dotenv
- Frontend: HTML, CSS, vanilla JavaScript
- Deployment: Railway via `railway.toml`
- CI: GitHub Actions with `npm run lint`, `npm run build`, and `npm test`

## Main Surfaces

- `/` - Market Command overview dashboard: live ticker, KPIs, chart, heatmap, watchlist, alerts, calendar, and news, plus TradingView market overview, technical analysis, and heatmap widgets, and the **On-Chain Intelligence** card (see [On-Chain Intelligence](#on-chain-intelligence)).
- `/crypto.html` - Crypto research and market links.
- `/market-intel.html` - Cross-asset and macro research links.
- `/traditional.html` - Traditional market research links.
- `/on-chain.html` - Curated on-chain tools hub.
- `/onchain.html` - API-backed on-chain analytics dashboard.
- `/ai-analysis.html` - TradingView chart snapshots with AI reads for crypto plus BTC-correlated macro tickers.
- `/directional-bias.html` - Directional Bias screener: which way trend and momentum are leaning across the token universe configured in Settings (all 25 defaults out of the box), scored by how many of six checks (RSI, MACD, VWAP, volume, EMA20/50, price vs EMA200) agree. BTC and USDT.D ride along as market context. Reads `BULLISH / BEARISH / NEUTRAL`; `LONG / SHORT` stay on the wire and on pages that publish an actual setup.
- `/local-extremes.html` - Local Extremes screener: whether price is stretched toward a possible local top or bottom, with bottom and top scored independently from Bollinger excursion, RSI extreme, divergence, liquidity sweep, volume climax and reversal confirmation. Direction and location are separate questions — a bullish bias and a confirmed local top are both legitimate at once. `/signal-screener.html` redirected here and to Directional Bias when the combined page was split.
- `/gann.html` (alias `/tradehunter/gann`; sidebar: TradeHunter → Gann Intelligence) - experimental Gann geometry on closed candles for the shared token universe: interactive Gann Fan with auto or click-to-set swing anchor, Square of Nine calculator, Gann Box / Gann Square / Square of 144, bar and calendar cycle windows, a price/time confluence matrix with Fibonacci, anchored VWAP, RSI, MACD and volume profile, a 15m–1W structure table, a multi-asset scan, and a walk-forward backtest against control baselines net of costs. Reuses the screener's cached Binance candles; no new API or key. Read-only `/api/gann/observations` serves TraderClaw. See [docs/gann-intelligence.md](docs/gann-intelligence.md).
- `/rsi-matrix.html` - Multi-Timeframe RSI Matrix: RSI 14 on 1W / 1D / 4H / 1H for crypto, indices, commodities, FX, dominance and stablecoins, with an AVG row that flags MTF overbought (≥70) / oversold (≤30). See [RSI Matrix](#rsi-matrix).
- `/tradehunter/market-matrix` (also `/market-matrix.html`) - Market Matrix: four interactive charts in a 2×2 split (NQ / DXY / BTC / USDT.D by default) for cross-market confirmation. See [Market Matrix](#market-matrix).
- `/kucoin-live-trades.html` - KuCoin Live Trades (sidebar: TradeHunter → Live Trades): a real-time, read-only execution terminal for KuCoin spot and USDT perpetuals (BTC, ETH, SOL) — Time & Sales, whale prints, rolling buy/sell volume, delta, buy pressure, CVD and activity charts. One shared server-side KuCoin WebSocket per market, fanned out to browsers over Server-Sent Events. See [KuCoin Live Trades](#kucoin-live-trades) and [docs/kucoin-live-trades.md](docs/kucoin-live-trades.md).
- `/decision.html` - Decision Engine: multi-asset regime score (BTC, breadth, SPY, QQQ, DXY, VIX, gold, oil, optional US10Y), asset-class rotation board, setup-quality ranking layered over the signal screener, execution levels (trigger / invalidation / target / R:R with explicit "do not trade" reasons), and a trading journal that grades whether the engine's calls were right.
- `/potential-buys.html` - Potential Buys (under **Trades** in the sidebar): a holding area for screenshots of stocks and crypto tokens worth a closer look. Paste, drag and drop, or pick screenshots (PNG, JPEG, WebP, GIF up to 15 MB); give each an optional ticker/note label; they stay until deleted from the page. Every ticker stack, screenshot card, opened folder and the full-size viewer has a **Chart ↗** link to that ticker's free TradingView chart (`public/assets/js/chart-links.js`): stocks stay bare (`NVDA`), known coins and pairs open the Binance USDT pair (`BTC` → `BINANCE:BTCUSDT`), `TOTAL3` / `BTC.D` open `CRYPTOCAP:`, and `#crypto` or `#stock` in a label settles an unknown or shared symbol. On phones these open in the TradingView app (see Settings). The red **Older than 3 days** card opens just the screenshots past that line, and `/potential-buys.html?view=old` links straight to that view (Main Hub's System Logs uses it when any need a look). Images are saved in `DATA_DIR/potential-buys/` and the list in `DATA_DIR/potential-buys.json`, so they survive restarts on the Railway volume. API: `GET/POST /api/potential-buys` (POST takes the raw image bytes with an image Content-Type), `PATCH/DELETE /api/potential-buys/:id`, and `GET /api/potential-buys/summary` (counts only: total, distinct #tickers, untagged, added in the last 24 hours and 7 days, older than 3 days and across how many tickers, newest and oldest times — never a label or image). Behind the owner login like the other pages, except that Main Hub's System Logs may read `/summary` from its server with `x-admin-key` (`ADMIN_API_KEY`): GET/HEAD only, that exact path only, header only. **From the iPhone**: a Share Sheet Shortcut posts to `POST /api/potential-buys/upload` with `x-broadcast-key` (`BROADCAST_LEDGER_API_KEY`, the phone briefings key) and Request Body = File (add a Convert Image → JPEG step first, since camera photos are HEIC). To file it under a ticker, the Shortcut asks *Ticker?* once per share and sends the answer as an `x-ticker` header (or `?ticker=`, or JSON `ticker`): `nvda`, `$NVDA` and `NASDAQ:NVDA` all land in the `$NVDA` stack, a blank answer saves it untagged, and anything that isn't one ticker-shaped word is refused with a 400. An optional note goes in `x-label` / `?label=` (`breakout` becomes `$NVDA breakout`). The reply's `message` (`Saved to $NVDA`) is for a Show Notification step, which is worth adding: Shortcuts' Get Contents of URL doesn't stop on an HTTP error, so without it a refused upload looks like it worked. A JSON body (`{ "imageBase64": … }`, from an Encode with base64 step) takes the same 15 MB of image as a File body; it skips the app-wide 2 MB JSON cap and is parsed only after the key is checked. That key can only add screenshots — listing, relabelling, deleting and viewing still need the login. Step-by-step setup is on the page under *Send screenshots from your iPhone*.
- `/trading-lab.html` - Trading Lab: paper execution with real TP1/TP2 scale-outs, ATR risk sizing, kill switches, a historical edge gate that scores every Decision Engine plan against how setups like it have actually performed, and bar-replay backtesting over the same engine. A menu on each page links its five parts: Accounts (this page), `/trading-lab-backtest.html` (chart, backtests, strategy comparison), `/trading-lab-trades.html` (open and closed trades with chart review), `/trading-lab-market.html` (market environment and regime analysis) and `/signal-diagnostics.html`. The chosen profile and account carry over between them. See [docs/trading-lab.md](docs/trading-lab.md).
- `/youtube-v2.html` - YouTube Intelligence: live streams, scheduled streams, and latest uploads from tracked channels, with Gemini video summaries in a popup.
- `/x-intelligence.html` - X Intelligence: curated X feeds per theme, with a per-post **Broadcast** button that sends the post (and its picture) to chosen Telegram channels. See [X Intelligence broadcasting](#x-intelligence-broadcasting). A toolbar filters the loaded posts in the browser (search, account, 1h/6h/24h/7d, media only — no extra requests), switches between Compact, Cards and Focus views, marks posts that were not in the feed at the device's last visit as NEW, and turns the template's animated background on or off (off by default when the OS asks for reduced motion). All of it is stored per browser in `localStorage`. An optional **Developing Stories** section (off by default, toggled in the feed settings) groups loaded posts from different accounts that share distinctive keywords within six hours — computed in the browser, no requests, never labelled as confirmed. See [docs/x-developing-stories.md](docs/x-developing-stories.md).
  **Manage Accounts → Following** analyzes the accounts a handle follows, in two views: **Inactive** lists those that have not posted for N days (or ever), and **By followers** ranks every follow by follower count, fewest first. It calls the admin-gated `GET /api/x/following?handle=<handle>[&refresh=1]`, which uses `X_API_BEARER_TOKEN` and needs an X API plan that includes the following lookup. A scan costs about one request per 1,000 follows (capped at 10,000), reads each account's last post date from its `most_recent_tweet_id`, and is cached in memory for 6 hours. Switching views, the day window, sorting and CSV export run in the browser.
- `/intelligence-portal.html` - **Intelligent Portal**: one standalone sidebar tab above YouTube Links and X Links. It lists X templates (read live from `/api/x/templates`) and YouTube categories (read live from `/api/youtube/channels/config`); each category opens `/x-intelligence.html?template=…` or `/youtube-v2.html?category=…`. Neither list loads feeds. When a category's name pairs with one on the other side (exact, or an unambiguous word match such as "Crypto" ↔ "Crypto & Stocks"), its hint links there too. Existing `#x` and `#youtube` bookmarks still highlight the matching list.
- `/settings.html` - Appearance, **Reporter -> Report Prompts** (a manageable library of named prompts per reporter desk) and Refresh Frequency, and **Screeners -> Token Universe**: a matrix that decides which tokens Directional Bias, Local Extremes and Pattern Scanner each scan. Saved on the server under `DATA_DIR/screener-settings.json`, so the scanners and the signal bot follow it rather than the browser. Binance USDT pairs can be added (verified against Binance first) beyond the shipped defaults. USDT.D is deliberately not in the matrix: it has no Binance candles to scan and already rides along with Directional Bias as market context.
- `/indicators.html` - Trading and market glossary.
- `/topic.html` - Topic explainers: each glossary category as a guided read (`?id=<topic>`, e.g. `?id=technical-indicators`; no id lists every topic). Text lives in `public/assets/js/glossary-topics.js`.
- `/concept.html?id=<concept>` - One glossary concept per page.
- `/reporter.html` - Reporter Room: the newsroom. **News Intelligence** is its first tab — live news, per-asset headlines, scheduled catalysts, a compact market-reaction strip, Master News, desk status and newsroom controls — alongside the four generated desk tabs (Geopolitics, Economics, Stocks, Crypto). See [News Intelligence tab](#news-intelligence-tab).
- `/briefings/geopolitics`, `/briefings/economics`, `/briefings/stocks`, `/briefings/crypto` - **Phone briefings**: what the iPhone Shortcut generated with ChatGPT, for reading on a computer. Under **Reporter** in the sidebar, replacing the old Emerging Markets / Economics Top 10 / Markets Top 10 desk pages (those URLs redirect here). See [Phone briefings](#phone-briefings).
- `/api/newsroom` - newsroom cycle records and health for the scheduled reporting run: one durable cycle per run, linking generated sections to broadcast receipts and Telegram message ids. See [docs/newsroom-cycles.md](docs/newsroom-cycles.md).
- `/api/broadcast-ledger/preflight` - answers the environment, persistence and routing half of [docs/production-verification.md](docs/production-verification.md) from inside the running service. Sends nothing, echoes no secret. `node scripts/verify-broadcast-ledger.js --url <host> --key <key>` runs it plus the read-only endpoint checks and prints a verdict.
- `/api/broadcast-ledger/broadcast` - sends a broadcast to Telegram **and** records the receipt in one call, from the real send result. Telegram never reports a bot's own messages back through `getUpdates`, so anything sent through this bot cannot be picked up by the channel watch and must go through here.
- `/api/broadcast-ledger/manual` - operational Broadcast Ledger with date/category/status filters, search, daily summaries, destination labels, attempt history, edit/delete, copy, and failed retry. **Ledger Settings** controls exact categories, per-category limits and duplicate windows, blocked-attempt recording, retention, sources, and destination names. See [docs/broadcast-ledger.md](docs/broadcast-ledger.md).
- `/api/farmclaw/handoffs` - X posts queued for the FarmClaw agent from the X Intelligence card button. FarmClaw claims them with the ledger key and acknowledges each with a receipt; the button shows success only after that receipt. See [docs/farmclaw-handoff.md](docs/farmclaw-handoff.md).
- `/api/reporter-news` - canonical Reporter news log: ShareBot/FarmClaw log each verified item through `POST /intake` (deduplicated on canonical URL), then a human approves the exact reviewed content with the separate approver key (`POST /:id/approval`), and FarmBot queueing and publication receipts are patched onto the same record. Shown as **Daily News Log** in the Reporter Room, grouped by America/Vancouver day. See [docs/reporter-news-log.md](docs/reporter-news-log.md).

## Setup

```bash
npm install
cp .env.example .env
npm run dev
```

Open `http://localhost:3000`.

For production-style local start:

```bash
npm start
```

## Validation

```bash
npm run lint
npm run build
npm test
```

`npm run lint` checks JavaScript syntax across source, scripts, and public assets. `npm run build` boots the Express app and verifies static HTML asset references and required docs. `npm test` runs the `node:test` API suite covering the admin guard, public probes, and the Trading Lab engines.

```bash
npm run parity -- --traderclaw ../traderclaw
```

`npm run parity` runs identical inputs through the ported JavaScript engines and the original TraderClaw Python ones and fails on any disagreeing field — covering summary and grouped metrics, edge-gate verdicts, checklist verdicts, sizing/levels, and full paper-trade lifecycles down to each individual exit. It needs a TraderClaw checkout and a `python3` (with `python-dotenv` and `requests` for the modules that import `config.py`); without them it reports that it skipped and exits 0. This is the check that gates archiving TraderClaw — see [docs/trading-lab.md](docs/trading-lab.md).

```bash
npm run backtest:patterns -- --symbols BTCUSDT,ETHUSDT,PEPEUSDT
```

`npm run backtest:patterns` walks the Pattern Scanner forward bar by bar over historical Binance klines (closed candles only, cached under `data/pattern-backtest/`). It scores each new breakout and divergence the way the pattern tracker does and compares the live `DEFAULTS` with ATR-scaled `impulseMin`/`breakoutBuffer` variants on a 70/30 in-/out-of-sample split. It writes [docs/pattern-backtest-report.md](docs/pattern-backtest-report.md). It needs no API key; `--offline` reruns from the cache. Behind an HTTPS proxy, Node's built-in `fetch` needs `NODE_USE_ENV_PROXY=1` (Node ≥ 22.21). The flags (symbols, intervals, days of history, split, minimum samples, output path) are listed at the top of `scripts/pattern-backtest.js`.

## Access Control

Website access is optional but recommended for deploys. Set `MARKET_DASHBOARD_LOGIN_PASSWORD` to put the dashboard behind `/login`. That owner password unlocks the full website. Set `ALPHA_TEAM_ACCESS_CODE` to give the Alpha Team a separate read-only password for shared `?view=alpha` pages; that role can open the shared Directional Bias, Local Extremes and Pattern Scanner review pages plus their read-only data APIs (`GET /api/directional-bias`, `GET /api/local-extremes`, `GET /api/signal-screener`, `GET /api/pattern-scanner`, `GET /api/watchlist`), but it cannot reach the rest of the dashboard, the Trading Lab, admin actions, broadcast endpoints or any journal/watchlist mutation. When both website passwords are blank, local/dev behavior stays open.

Action/mutation endpoints are guarded by a shared secret so a public deploy cannot let anonymous visitors spend API credits or send Telegram messages. Set `ADMIN_API_KEY` on the server to enable them; while it is blank these endpoints return `503`:

- `POST /api/daily-report/generate`, `POST /api/daily-report/logs/import`
- `POST /api/ai-analysis/generate`, `POST /api/ai-analysis/broadcast`
- `POST /api/telegram/test`, `GET /api/telegram/diagnose`
- `POST/PATCH/DELETE /api/decision/journal` (trading-journal writes)

Guarded requests must carry an `x-admin-key` header matching `ADMIN_API_KEY`. The Reporter, AI Analysis, and Settings pages prompt for the key on first use and store it in the browser's `localStorage`. `ADMIN_API_KEY` is separate from the website login: owner login controls browsing, while the admin key controls write/broadcast actions. The public `/api/health` probe returns only `{ "status": "ok" }`; provider-key and cache detail are returned only to admin requests.

### Endpoints reachable without the website login

When `MARKET_DASHBOARD_LOGIN_PASSWORD` is set, site auth runs ahead of every route, so anything not listed here answers `401` (or a `/login` redirect for pages) before its own router is reached. The full list of exceptions:

- `GET`/`HEAD /api/youtube/channels` and `/api/x/accounts` — Main Hub's tracked-feed tabs may read the existing feeds with a valid `x-admin-key` header matching `ADMIN_API_KEY`. Main Hub uses its existing `MARKET_DASHBOARD_ADMIN_KEY` and `MARKET_DASHBOARD_BASE_URL`; provider keys remain here. These routes reuse the same tracked channels, default X template, ingestion and caches as the Intelligence pages. This is not a regional trends API. No neighbouring configuration/diagnostic routes or mutations are opened, and query-string keys are not accepted. Deploy this auth change before the Main Hub tabs. Without it, a locked Market Dashboard correctly returns `401` and Main Hub shows the feed as unavailable.

- `/login`, `POST /auth/login`, `POST /auth/logout` — the login flow itself.
- `POST /api/alpha-team/access` — the Alpha Team code exchange.
- `GET /api/health` — the minimal deploy probe.
- `GET /api/decision` — read-only market decision data, polled by the TraderClaw agent, which authenticates no session cookie. This is the exact path only: `/api/decision/journal` and every mutating journal route still require the owner session (and, for writes, `ADMIN_API_KEY`).
- `/api/broadcast-ledger*` — machine callers that present `BROADCAST_LEDGER_API_KEY` or `ADMIN_API_KEY`; the ledger routes still enforce that key themselves. See [docs/broadcast-ledger.md](docs/broadcast-ledger.md).
- `/api/reporter-news*` — same machine-caller bypass and key as the broadcast ledger; writes still require the key. `POST /api/reporter-news/:id/approval` is bypassed only for the approver key, which the route enforces. See [docs/reporter-news-log.md](docs/reporter-news-log.md).
- `POST /api/phone-briefings*` — the iPhone Shortcut pushing its briefings, with the same machine-caller bypass and key as the broadcast ledger. Reading them still needs the owner session. See [Phone briefings](#phone-briefings).
- `GET /api/gann/observations` — TraderClaw's read-only, experimental Gann observations, with a valid `x-admin-key` matching `ADMIN_API_KEY` and no session. The exact path and read methods only; every other `/api/gann/*` route needs the owner session.
- `GET /api/x/handles?handles=OpenAI,AnthropicAI` — posts for the handles named (at most 25, comma-separated), for Main Hub's **AI on X** feed. Main Hub keeps that list in its own Settings, so these handles are not tracked here, join no template and never appear in X Intelligence; they share the per-handle feed cache and provider fallbacks. Admin-gated (an uncached handle spends X API credits). Main Hub reads it from its server with the `x-admin-key` header: that exact path, GET/HEAD only, header only. Same response shape as `/api/x/accounts` without `template`.
- `GET /api/market-session` — which trading session is open right now, read by Main Hub's Daily Dashboard from its server with no cookie to present. Clock arithmetic over published session hours: no account data, no market data, no credential, and the overview chip already computes the same answer in every visitor's browser. The exact path only, read methods only.

Everything else — including all Trading Lab paper-trade and mutation endpoints, settings, and the rest of `/api/decision/*` — needs a session. The Alpha Team role additionally reaches only the shared `?view=alpha` pages (Directional Bias, Local Extremes, Pattern Scanner) and their read-only data APIs; every write on those APIs, including starring a pair into My Trades, still answers `403` for that role.

Verify this model against a running deploy with `npm run smoke:decision` (see [Production smoke check](#production-smoke-check)).

### Production smoke check

The test suite runs against a local app, so it cannot see a deploy's own environment — a site password that is set, an admin key that is not, a provider key that expired. `npm run smoke:decision` covers that gap from outside:

```bash
DASHBOARD_URL=https://your-dashboard.up.railway.app npm run smoke:decision
# or
npm run smoke:decision -- https://your-dashboard.up.railway.app
```

It sends no cookies, so it sees exactly what the TraderClaw agent sees, and checks in order: the health probe answers; `GET /api/decision` returns `200` without a login; the payload echoes the interval and carries a regime label/score and scored setups with a direction and action; `/api/decision/journal` and the Trading Lab still answer `401`/`403`; and a write to `/api/decision` is rejected rather than inheriting the read bypass.

It has two modes, because "is the deploy up?" and "is the deploy usable?" are different questions:

| Mode | Answers | Degraded market data |
| --- | --- | --- |
| normal (default) | reachability and the access model | `WARN` — a provider outage is not a broken deploy |
| `--strict` | trading health: a real scored setup with a direction and action, a regime, and market data that is not wholly fallback | `FAIL` — reachable but unusable is not green |

```bash
npm run smoke:decision -- https://your-dashboard.up.railway.app --strict
```

Output is `PASS`/`WARN`/`FAIL` per check with the URL and HTTP status, and the exit code is non-zero if any check fails. Every request is a `GET` apart from one `POST /api/decision` that is asserted to be *rejected*; nothing it does can mutate production state or place a trade. Optional: `DECISION_INTERVAL` (default `4h`), `SMOKE_TIMEOUT_MS` (default `20000`), `SMOKE_STRICT=1` as an alternative to `--strict`.

### Macro calendar and news risk

The Decision Engine gates news risk on "is a high-impact release inside the next 45 minutes?", and that answer feeds setup quality — so a calendar event has to be a real instant, not a clock label.

Every event resolves to `at`, a UTC ISO timestamp, or to `null`:

| Feed value | `at` | `precision` |
| --- | --- | --- |
| `2026-08-23T08:30:00-04:00`, `…Z`, epoch seconds/ms | the instant it states | `exact` |
| `2026-08-23 09:45` (no offset) | read in `MACRO_CALENDAR_TIMEZONE` | `assumed` |
| `08:30 ET`, `14:00 UTC` | read in the labelled zone, which beats the configured default | `assumed` |
| `08:30` (bare) | today, in `MACRO_CALENDAR_TIMEZONE` | `assumed` |
| `TBA`, unparseable, absent | `null` | `unknown` |

Two rules follow from that:

- **Events dated to another day are dropped.** Yesterday's CPI is never counted down to; `droppedNotToday` reports how many were excluded.
- **An event with no `at` never produces a countdown.** It still raises news risk to medium — a high-impact release at an unknown time is a reason for caution — but nothing claims it is "in 12 min". Fallback events are all `at: null` for exactly this reason: seed data must never trigger a blackout.

`GET /api/decision` reports the outcome under `dataQuality.calendar`:

```json
{
  "source": "macro_calendar_url", "live": true, "reason": null,
  "timezone": "America/New_York", "events": 2, "droppedNotToday": 1,
  "timing": { "total": 2, "exact": 0, "assumed": 1, "untimed": 1 }
}
```

When it falls back, `reason` says which of these happened — `not-configured`, `request-failed`, `invalid-shape`, `empty-feed`, `no-events-today` — with `detail` carrying the underlying error. A fallback calendar means news risk is being scored off static seed data, so `npm run smoke:decision -- --strict` fails on it.

If `timing.exact` is 0 while `assumed` is non-zero, no event states its own offset and every time is only as correct as `MACRO_CALENDAR_TIMEZONE`. Prefer a feed that emits ISO timestamps with offsets.

### Paper pipeline reconciliation

`GET /api/trading-lab/pipeline` answers the question no single store could: of everything the signal bridge evaluated, where did each one end up, and did anything silently disappear?

Three stores hold three different kinds of record, and they are deliberately not the same thing:

| Store | File | What it is |
| --- | --- | --- |
| `SignalActionStore` | `signal-bridge-log.json` | the **evaluation** ledger — one row per scored transition, whatever the outcome. The denominator. |
| `PaperTradingService` | `trading-lab/<book>/{positions,history}.json` | the **execution** ledger — paper fills and their closes. |
| `TradeJournalService` | `trade-journal.json` | the **human** journal — hand-logged and hand-graded through the admin-keyed route. |

The reconciliation view reads all three and writes none of them. In particular it never feeds the human journal: its win-rate and expectancy statistics are only meaningful because a person vouched for every row, so an automated dump would quietly destroy them. The journal is reported alongside, labelled `maintainedBy: "human"`.

`reconciled` is `true` only when every evaluated row reached a terminal status carrying a reason, and every bridge-owned paper fill has an evaluation row behind it. Anything else appears in `discrepancies` (`unknown-status`, `missing-reason`, `missing-attribution`, `unlogged-fill`) with enough detail to go looking. A `summary` line reads like `73 evaluated, 70 blocked, 2 dry-run, 1 failed, 0 unaccounted`.

Note that zero bridge-owned fills is the **designed** outcome today, not a broken pipeline: the Signal Bot has no registered strategy identity, so persistent execution is refused by attribution even when `SIGNAL_BOT_PAPER_TRADE_ENABLED=true`. The view says so explicitly in `execution.note` rather than leaving a bare zero to be misread.

### Reporter prompts and refresh frequency

Settings -> Reporter manages the requests the four reporter desks generate with. A **prompt** is a named block of text bound to one desk (Geopolitics, Economics, Stocks/Markets, Crypto/Emerging Markets); each desk generates with whichever of its prompts is in use. Prompts can be added, retitled, duplicated, moved between desks and deleted, and `{date}` in the body is replaced with the generation date. Every desk also ships a default prompt that can be retitled, rewritten and reset but not deleted, so a desk can never be left with nothing to generate from — deleting the prompt a desk was using drops it back to that default. The library lives in the browser under `reporterPrompts:v1`; prompts saved under the older per-section keys are carried into it on first read.

An unedited desk default sends no prompt with the request, which lets the server's own longer prompt for that desk run — only text the user actually wrote is sent as an override. Retitling a default is therefore a label change and does not start overriding the server.

**Refresh Frequency** (Daily / Every 2 Days) is the shortest gap between two briefings for the same desk. It travels as `ttlHours` on the generate request, and the reporter turns it into a cooldown in whole calendar days: generating again inside the window returns the saved report with `generationSkipped` and `nextGenerationDate` rather than spending another OpenAI call. The gate counts calendar days rather than a rolling window, so a briefing generated at 11pm under **Daily** can be remade the next morning. A sub-day `ttlHours` floors at one day. The setting is stored per browser, so it governs generations started from that device; a scheduled cycle sends whatever `ttlHours` its caller uses.

### News Intelligence tab

`/reporter.html` is the newsroom, not a market dashboard. Its tab row is:

```text
[ 📰 News Intelligence ] [ 🌍 Geopolitics ] [ 🏦 Economics ] [ 📈 Stocks ] [ ₿ Crypto ]
```

The four desk tabs are the generated reports, unchanged. **News Intelligence**
is the workspace they are produced from, and is the default tab:

```text
Live News            economic calendar + breaking top stories
News Discovery       per-asset headlines + the newsroom's own wire
Catalysts & Schedules macro calendar + Calendars & Tools
Market Reaction      compact strip — how assets responded
Reporter Output      Master News + newsroom status/controls
Latest Desks         the four desks, each opening its report tab
Global Context       optional background, collapsed by default
```

The economic calendar, top stories, the macro calendar, News Pulse and
Calendars & Tools used to sit on the Overview page. They are newsroom inputs,
so they live here now, and Overview no longer carries them. The sidebar
entries and the indicators glossary cross-references were repointed rather
than dropped: `/reporter.html#economic-calendar`, `#top-stories`,
`#news-pulse`, `#macro-calendar` and `#calendars-tools` each select the News
tab, open the section if it is collapsed, and scroll to the panel.

- **`news` is a UI tab, never a report section.** The backend still has exactly
  four sections. `news` is deliberately absent from `sectionOrder`, so it never
  reaches generation, broadcast routing, the generation log or Master News —
  and a generation is refused for anything that is not a desk.
- **Switching tabs swaps two views, it does not rebuild them.** Third-party
  panels stay mounted once activated, so leaving a desk and coming back costs
  no further embed loads.
- **The newsroom does not duplicate the trading pages.** If a panel answers
  "what should I trade?" it belongs on the Terminal Suite, the screeners or
  Market Intel — not here. Heatmaps, the forex matrix, the rates board and the
  FRED macro charts stay defined in `reporter-widgets.js` so any page can
  declare one with `data-intel-widget`, but the Reporter mounts none of them.
- **Own data first.** The reaction strip, the catalyst list and News Pulse
  share one `/api/overview` call — the payload the Main Hub already renders — so Reporter
  introduces no market API call of its own. The poll matches the hub's 90s
  cadence and is skipped while the tab is hidden. The session label is clock
  arithmetic from `public/assets/js/trading-sessions.js`, not a request. Rows
  the configured macro feed does not carry (US 10Y yields in a default install)
  render as "Not configured" and name the env var that supplies them.
- **Earnings are links, not a feed.** No embed provider offers an earnings
  calendar widget, and the page will not take on a new data dependency for one.
  The panel shows the scheduled catalysts already in the payload — marking
  times it cannot confirm — and links out for the earnings list.
- **Nothing third-party loads until it is needed.** Panels are declared, not
  embedded: `<div class="intel-widget" data-intel-widget="economicCalendar">`.
  `reporter-widgets.js` mounts one as it approaches the viewport, shows a
  placeholder while it loads, and replaces a panel that never produces a frame
  with "Market data unavailable", a Retry and a link to the source. A collapsed
  section fetches nothing, so Global Context costs nothing until opened. Market
  News repoints one frame between assets rather than holding eight.
- **A provider outage is contained.** Every panel fails on its own; the AI
  Reporter, generation, Broadcast and saved reports keep working with all of
  them down.
- **Fixed desk pages open straight into their report.** The template still
  supports single-desk paths, but `/emerging-markets.html`,
  `/economics-top-10.html` and `/markets-top-10.html` now redirect to the
  [phone briefings](#phone-briefings) that replaced them.
- **Master News is ranked on the server.** Cards show rank, headline, desk,
  score, the other desks that covered the event, affected assets (with the
  text that names them; desk-view assets are drawn dashed), why it matters,
  collection time and the story's own sources. Nothing is ranked in the
  browser; see [Master News](#master-news).

Page styles live in `public/assets/styles/reporter.css`; shared Market Command
primitives stay in `command.css`.

### Phone briefings

The Geopolitics, Economics, Stocks and Crypto briefings are generated on the
phone: an iOS Shortcut asks ChatGPT every two days, and Main Hub's reminder card
says how long it has been since it last ran. This server only keeps a reading
copy, so the same briefing can be read on a computer. Nothing here generates,
spends credits or posts to Telegram.

After each **Ask ChatGPT** step, the Shortcut adds **Get Contents of URL**:

- URL `https://<host>/api/phone-briefings/<desk>` — `geopolitics`, `economics`,
  `stocks` or `crypto` (`markets` is accepted for stocks). The reading page's
  own address, `https://<host>/briefings/<desk>`, takes the same keyed `POST`;
  without the key either one answers `401` rather than redirecting to the login
  page (which a Shortcut reports as a lost network connection).
- Method `POST`, header `x-broadcast-key: <BROADCAST_LEDGER_API_KEY>` (or
  `Authorization: Bearer <key>`).
- Request Body **JSON** with one field, `text`, set to the ChatGPT result
  (optional `title`). A form field `text` or a raw `text/plain` body also works.

To send all four in one request, `POST /api/phone-briefings` with
`{ "geopolitics": "…", "economics": "…", "stocks": "…", "crypto": "…" }`.

Two more Shortcuts push reports the same way: `btc-analytics` (BTC Analytics)
and `dominance` (Market Dominance; `market-dominance` and `btc.d` are accepted).
They have no `/briefings/<desk>` page; Overview v2's report widget shows them
on its **📊 BTC Analytics** and **🥧 Market Dominance** tabs next to
**📰 News desks** — the newest report and the three before it, each opening in
the review dialog. `GET /api/phone-briefings` lists every category with its
`group` (`news` or `analytics`). The bare name `btc` still means the Crypto desk.

Re-sending the same text for a desk is stored once. Each desk keeps its last 30
runs in `<DATA_DIR>/phone-briefings.json`; the page shows the newest, a picker
for earlier runs, and marks a desk amber once its latest briefing is over 48
hours old. `GET /api/phone-briefings`, `GET /api/phone-briefings/:desk` and
`GET /api/phone-briefings/:desk/:id` are the reads behind the page.

### Newsroom cycles

`/api/newsroom` records one durable **cycle** per scheduled reporting run, so "did the 13:00 run happen, and how far did it get?" has an answer even when the run failed before writing a report or a receipt. See [docs/newsroom-cycles.md](docs/newsroom-cycles.md).

A cycle links the two records that already existed — the reporter generation log (what was written) and the broadcast ledger (what was sent) — under one id:

```text
cycle -> generated sections -> broadcast receipts -> destinations -> Telegram message ids
```

`queued -> generating -> generated -> delivering -> completed`, with `preflight_failed`, `generation_failed`, `delivery_partial` and `delivery_failed` as the failure states. Generation and delivery failures are deliberately distinct: **a cycle that generated its report and failed to deliver is redelivered, never regenerated.**

- A scheduled cycle's identity is its slot floored to the minute, and find-or-create runs under the store's exclusive lock, so a doubled cron invocation joins the existing cycle instead of forking a parallel run. Category-level broadcast idempotency is unchanged and still enforced by the ledger.
- Every failure is classified `retryable` (429, 5xx, timeouts, network) or `non_retryable` (401/403, 404, 400, missing credentials) before it is stored, so an authentication or configuration fault is not retried on a loop. `HTTP 401: User not found` gets its own code, `provider_user_not_found` — see [docs/newsroom-401-verification.md](docs/newsroom-401-verification.md).
- A lightweight preflight checks credentials, sections and routing before anything is generated or sent, in the same `pass` / `warn` / `fail` vocabulary as the broadcast preflight. Point `NEWSROOM_AGENT_PREFLIGHT_URL` at the gateway's identity endpoint and the ShareBot/OpenClaw agent route becomes a real gate — a credential it no longer recognizes fails the cycle before anything is spent. Leave it unset and the route reports `warn: not verified`, never a pass.
- **Delivery is cycle-exact.** Each generated section records `generationRef` — `{ cycleId, generatedAt, section }` — naming the one stored generation it stands for, and delivery rebuilds the report from those references rather than from the reporter's latest cache. Without that, a cycle whose delivery failed and is retried after a *later* cycle regenerated the same section would publish the later text under the earlier cycle's receipts. A same-day reused section points at the original generation and records `reusedFromCycleId`, so the reuse stays traceable. `peekReport()` still serves the Daily Reporter page, where "latest" is the intended answer.
- **Unprovable content is never sent.** If a section the cycle claims to have generated cannot be resolved to exactly one stored generation, delivery does not substitute the latest report and does not regenerate: it records `generation_reference_missing` (or `generation_reference_ambiguous`) against the cycle and sends nothing for it. Cycles recorded before references existed are read as they were written and resolved by cycle id, section and exact timestamp — and fail closed when that cannot identify one generation.
- `GET /api/newsroom/health` is a read-only operational summary (last successful cycle, last attempted cycle, current cycle, next expected run, most recent classified error, generated/delivered/failed counts, reporter model) carrying no credential, prompt body or message text. It is the one newsroom endpoint a machine may read with an `x-admin-key` instead of a browser session, so Agent Office's ShareBot67 panel can read it server-to-server: GET/HEAD only, that exact path only, header only. Everything else in `/api/newsroom` stays behind the owner session, and the writes behind the admin guard as well.

Storage is the same locked/atomic JSON the reporter log and ledger use — `<DATA_DIR>/newsroom-cycles.json`. No database was introduced: the reporter has no database layer to extend and the existing primitives were built for this exact fan-out-then-write pattern. Nothing here starts a timer; the schedule lives in the external cron, which calls `POST /api/newsroom/cycles/run` with the slot's `scheduledAt`.

### Master News

The Reporter Room's Top 5 / Top 10 is a cross-desk ranking built on the server from the four saved desk reports: candidates are parsed out of each desk, deduplicated across desks by canonical source URL and event-level similarity, scored on market impact (30%), event magnitude (25%), cross-market breadth (20%), freshness (15%) and source reliability (10%), and stored as a snapshot (`<DATA_DIR>/master-news-snapshots.json`) with its ranking version, weights, input references and a per-story rationale. The Top 5 is always the first five of the same Top 10. Ranking is deterministic string processing — it makes no AI call, so reading it (`GET /api/daily-report/master`) is free and every reader sees the same snapshot. Reproduce the reference ranking with `node scripts/master-news-fixture.js`. See [docs/master-news.md](docs/master-news.md).

## Environment Variables

Most keys are optional. The app is designed to degrade to fallback data where possible.

### Core

- `PORT` - local/server port, defaults to `3000`.
- `DATA_DIR` - persistent file directory for reporter logs/caches and X feed cache. On Railway, set this to the mounted volume path, usually `/app/data`.
- `MARKET_DASHBOARD_LOGIN_PASSWORD` - optional owner website password. When set, unauthenticated visitors are redirected to `/login`.
- `ADMIN_API_KEY` - shared secret enabling action/mutation endpoints (see [Access Control](#access-control)). Blank means those endpoints are disabled (`503`).
- `BROADCAST_LEDGER_API_KEY` - shared secret for the broadcast receipt ledger (`/api/broadcast-ledger`). Falls back to `ADMIN_API_KEY`; blank for both disables those endpoints (`503`). See [docs/broadcast-ledger.md](docs/broadcast-ledger.md).
- `BROADCAST_LEDGER_RATE_LIMIT_PER_MIN` - per-IP rate limit for the ledger endpoints, defaults to `60` (`0` disables).
- `REPORTER_NEWS_APPROVER_KEY` - the only credential that can approve reporter news (`x-approver-key` on `POST /api/reporter-news/:id/approval`). Held by the human approval path only, never by FarmClaw/ShareBot67. No fallback: blank, or equal to the ledger/admin key, disables approval (`503`). See [docs/reporter-news-log.md](docs/reporter-news-log.md).
- `BROADCAST_LEDGER_INGEST_ENABLED` - set to `true` to watch the configured Telegram channels and auto-record every post as a broadcast receipt, whichever path sent it. Off by default; requires Telegram to be configured.
- `BROADCAST_LEDGER_INGEST_INTERVAL_MS` - channel poll interval, defaults to `60000` (floor `15000`).
- `BROADCAST_LEDGER_NOTIFICATION_CHAT_IDS` - private Telegram `chatId` or `chatId:threadId` targets for enabled ledger alerts. No alerts are delivered when blank.
- `OPENAI_API_KEY` - enables report generation.
- `ANTHROPIC_API_KEY` / `XAI_API_KEY` - optional; let desks be written by
  Claude or Grok. Settings → Reporter → **Briefing AI** picks the AI, model and
  prompt per desk (saved in `DATA_DIR/briefing-ai-settings.json`) for the desk
  pages, Today's Top 10 Run News, the Reporter Room and the scheduled newsroom.
  Each AI searches the web itself (OpenAI and xAI Responses `web_search`,
  Anthropic's server-side web search). **Load models** lists the models each
  key can use. Changing a desk's AI, model or prompt allows a fresh run that
  day; the same choice twice inside the refresh window reuses the first run.
  The FarmBot Top 10 merge still ranks with OpenAI.
- `REPORTER_MODEL` - OpenAI model for reporter generation, defaults to `gpt-5.4-mini`.
- `REPORTER_PRICE_INPUT_PER_MTOK`, `REPORTER_PRICE_OUTPUT_PER_MTOK`, `REPORTER_PRICE_WEB_SEARCH_PER_CALL` - optional USD unit prices for the reporter's cost estimate. Usage (tokens, web searches) is always measured; without prices no dollar figure is shown. See [docs/master-news.md](docs/master-news.md#cost-measurement).
- `REPORTER_DAILY_GENERATION_LIMIT`, `REPORTER_DAILY_BUDGET_USD` - optional caps on paid reporter generations per America/Vancouver day (`0`/blank = no cap). A refused generation spends nothing and still serves the saved report.
- `MASTER_NEWS_WEIGHTS` - optional JSON of Master News ranking weights (`marketImpact`, `eventMagnitude`, `crossMarketBreadth`, `freshness`, `sourceReliability`); renormalized to sum to 1, stored on every snapshot. Blank uses the documented defaults.
- `NEWSROOM_SECTIONS` - sections one scheduled newsroom cycle is expected to produce. Blank means the reporter's default set (`geopolitics`, `economics`, `markets` (Stocks), `crypto`). See [docs/newsroom-cycles.md](docs/newsroom-cycles.md).
- `NEWSROOM_EXPECTED_RUN_TIMES_UTC` - optional `HH:MM,HH:MM` in UTC, used only to report the next expected run in `/api/newsroom/health`. The schedule itself lives in the external cron; this app starts no timer for it.
- `NEWSROOM_CYCLE_HISTORY` - how many newsroom cycles to retain, defaults to `200`. Cycles hold no report text, so history is cheap.
- `NEWSROOM_ALLOW_PARTIAL_DELIVERY` - set to `true` to deliver the sections that exist when another expected section could not be generated. Off by default; a cycle delivering an incomplete report ends `delivery_partial`, never `completed`, and never sends a section it did not generate itself.
- `NEWSROOM_AGENT_PREFLIGHT_URL`, `NEWSROOM_AGENT_PREFLIGHT_HEADER`, `NEWSROOM_AGENT_PREFLIGHT_TOKEN`, `NEWSROOM_AGENT_PREFLIGHT_EXPECT`, `NEWSROOM_AGENT_PREFLIGHT_TIMEOUT_MS` - read-only identity check against the ShareBot/OpenClaw gateway, run before a cycle spends anything. Must be a GET that reports who the credential is, never a run endpoint. Without a URL the agent route is reported as `warn: not verified` — never as passing. See [docs/newsroom-401-verification.md](docs/newsroom-401-verification.md).
- `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_IDS` - enable Telegram delivery. By default each news category is locked to its approved topics: `Stock`, `Crypto` and `Economics` to `-1001841650798:6297` and `-1001941064823:984`, and `Geopolitics` to the War Room, `-1001841650798:75972`. The two sets do not overlap. These targets **replace** the configured chat list rather than adding to it, so a broader `TELEGRAM_CHAT_IDS` cannot widen news routing. The policy applies to ledger broadcasts (first delivery and retry) and to the Daily Reporter's per-category sends alike — one table in `src/services/news-routing.js` serves both. The persisted **Restrict news categories to their approved topics** Ledger Setting controls it. Any category's groups and topics can be changed under **Settings → Telegram → News Category Routing** (stored in the ledger settings as `categoryDestinations`; see `docs/broadcast-ledger.md`).
- `MARKET_DASHBOARD_URL` - public base URL used for Alpha Team `Visit:` links.
- `ALPHA_TEAM_ACCESS_CODE` - optional read-only password for Alpha Team shared pages opened with `?view=alpha`.

### Market Overview

- `OVERVIEW_CACHE_MS` - overview cache TTL.
- `MARKET_DATA_PROVIDER` - defaults to `coingecko`.
- `MARKET_DATA_BASE_URL`, `MARKET_DATA_TIMEOUT_MS`, `MARKET_DATA_RETRIES`.
- `MARKET_DATA_CACHE_MS` (60 seconds), `MARKET_CHART_CACHE_MS` (5 minutes) - shared CoinGecko response caches with concurrent request deduplication, independent of the selected Overview range.
- `COINGECKO_REQUEST_INTERVAL_MS` (2200), `COINGECKO_RATE_COOLDOWN_MS` (60000) - space provider requests and pause all CoinGecko endpoints after a 429. Honor the full `Retry-After`; consecutive rate limits increase the pause up to 15 minutes, or longer when requested by the provider. 429s are not immediately retried.
- `MARKET_DATA_STALE_MAX_MS` (24 hours) - maximum age of last successful market/news snapshots served as delayed data during outages. Snapshots are saved to `market-data-snapshots.json` in the app's data directory; use persistent `DATA_DIR`/Railway storage to retain them across deploys. Sample values remain explicitly marked as fallback when no usable snapshot exists.
- `COINGECKO_DEMO_API_KEY`, `COINGECKO_API_KEY`, `COINGECKO_KEY_HEADER` - optional CoinGecko auth.
- `FINNHUB_API_KEY`, `FINNHUB_BASE_URL` - live equity quotes, macro/FX board and general market news by default.
- `MARKET_NEWS_URL` - optional JSON news feed overriding Finnhub news. `MARKET_NEWS_CACHE_MS` defaults to 5 minutes; failed or empty responses retain the last successful headlines as delayed data.
- `MACRO_DATA_URL` - optional JSON macro feed (`{symbol, name, price, changePercent}` rows); takes priority over Finnhub for the macro board.
- `MACRO_SYMBOLS` - `DISPLAY=PROVIDER_SYMBOL` pairs for the Finnhub macro adapter; defaults to free-tier ETF proxies (`XAU=GLD,DXY=UUP,WTI=USO,VIX=VIXY`).
- `MACRO_DATA_PROVIDER` - set to `none` to force static macro fallback.
- `MACRO_CALENDAR_URL` - optional JSON macro-calendar feed. Accepts a bare array or `{events|items|data: [...]}`; each row needs a title (`title`/`event`/`name`), an impact (`impact`/`importance`), and a time (`time`/`datetime`/`date`/`timestamp`, or a `date` plus a `time`). See [Macro calendar and news risk](#macro-calendar-and-news-risk).
- `MACRO_CALENDAR_TIMEZONE` - the zone a feed's bare clock labels are published in, e.g. `America/New_York`. Defaults to `UTC`. Only consulted when the event itself carries no offset.
- `DECISION_CACHE_MS` - Decision Engine payload cache TTL, defaults to `120000`. The engine reuses the feeds above; adding a `US10Y` row via `MACRO_SYMBOLS` or `MACRO_DATA_URL` enriches its regime score and rotation board with live yields.

### Signal Bot Telegram Alerts

Signal Bot Telegram messages are formatted for Jason's Alpha Team group. They are intentionally high-signal ops updates: each signal includes tier, symbol/timeframe, pattern label, bias, trend regime, indicator evidence, Trading Lab verdict, concise risk framing, and a `Visit:` link when `MARKET_DASHBOARD_URL` is configured. Pattern Scanner alerts use the same style for breakouts and fresh divergences, linking only to available dashboard pages. Shared links open in Alpha review mode (`?view=alpha`), where the requested page renders without the dashboard sidebar/tabs. When `ALPHA_TEAM_ACCESS_CODE` is configured, the shared page can be opened with the Alpha Team read-only password. Messages must stay free of secrets, private account details, account-mode wording, internal dry-run wording, and financial-advice framing. Unfinished setup sources should appear as blurred `BETA` modules inside the dashboard, not as direct group links.

The bot queues each Telegram message and destination in `signal-bot-state.json` before sending. Keep the file on the persistent `DATA_DIR` volume and run one Signal Bot worker for that volume. The next scan retries temporary failures and honors Telegram's rate-limit delay. Queued alerts expire after 24 hours, and the service logs failures and expiry. If Telegram accepts a message but the acknowledgment is lost, a retry can deliver a duplicate.

The bot keeps a heartbeat (when its last scan started and finished) in the same file, so it knows how long scanning was down across a restart. `GET /api/pattern-tracker/bot-health` reports its state: `ok`, `degraded` (scans finish but a scanner failed for every token), `stale` (no scan finished for two intervals plus 5 minutes), `stuck` (one scan has run that long), `starting` or `disabled`, plus the latest stretch with no scan. The Pattern Scanner Track Record page shows a warning when it is not `ok`, and names the latest gap so missing entries are not read as quiet markets. Set `SIGNAL_BOT_HEALTH_ALERTS=true` to also post a short notice to the alert chats when scanning stops and when it resumes; it is off by default because those chats are the signal audience.

### Live Scanner

Generates its own BTC signals from Bitget USDT-perpetual candles instead of waiting on TradingView alert webhooks. Closed candles only, paper trades only, one open position per symbol, and one entry per symbol + direction + candle close time (persisted across restarts). Status is exposed at `GET /api/live-scanner/status` and rendered on `/signal-diagnostics.html`.

- `ENABLE_LIVE_SCANNER` - off unless set to exactly `true`.
- `LIVE_SCANNER_SYMBOL` - defaults to `BTCUSDT.P`; the `.P` suffix maps to Bitget's `BTCUSDT` contract on `USDT-FUTURES` and is kept as the ledger symbol.
- `LIVE_SCANNER_TIMEFRAME` - `1m`, `3m`, `5m`, `15m` (default), `30m`, `1h`, `4h`, `6h`, `12h`, `1d`.
- `LIVE_SCANNER_STRATEGY` - defaults to `mindset_v1` (EMA20/50 trend with an RSI band filter). Validated against the strategy registry at startup: an unknown, backtest-only or otherwise scanner-ineligible id makes the scanner refuse to start with a configuration error rather than silently falling back. Backtest-only strategies such as `smc_v1` are not selectable here. Scanner eligibility means *paper* execution on live candles — it is not real-money approval, and nothing in this repo is real-money eligible.

**Read-only backtester reports.** On a login-protected deployment, set `TRADING_LAB_READ_KEY` to a unique secret generated with `openssl rand -hex 32`. Send it over HTTPS in the `x-trading-read-key` header from a server-side client. GET and HEAD requests can read `/api/trading-lab/strategy-accounts` (balances and positions), `/api/trading-lab/strategy-accounts/:id` (metrics and history), and `/api/trading-lab/live-research` (runner status). The key grants no session or write access. Blank keys, keys shorter than 32 characters and keys matching site, admin, ledger or approval credentials disable this access. Rotate or remove the variable and restart to revoke the old key. Existing public access rules are unchanged when site login is disabled.

The **backtester** takes a strategy from its own registry (`GET /api/trading-lab/strategies`) and can compare strategies side by side over one candle fetch (`POST /api/trading-lab/backtest/compare`). Each registry entry carries research lifecycle metadata (`status`, `supportsLiveScanner`) plus two **computed** eligibilities that are deliberately not the same thing: `scannerEligible` (the live scanner may run it forward against a *paper* ledger — true for `mindset_v1`) and `realMoneyEligible` (validation complete enough that real-money execution could later be approved — **false for everything**). A backtest can be recorded as an **experiment** (`record: true`) that is readable at `GET /api/trading-lab/experiments`. See [docs/trading-lab.md](docs/trading-lab.md#strategies).
- `LIVE_SCANNER_INTERVAL_MS` - poll cadence, defaults to `60000`.
- `LIVE_SCANNER_CONTEXT_INTERVAL` - higher timeframe feeding the checklist's regime/daily-bias buckets, defaults to `4h`.
- `LIVE_SCANNER_BOOK` - Trading Lab book scanner trades land in, defaults to `main`.
- `LIVE_SCANNER_PAPER_TRADE_ENABLED` - defaults to `true` once the scanner is enabled; set `false` for an observe-only run that scores and logs signals but opens nothing.

### Live Strategy Research Accounts

Trading Lab continuously evaluates every candle-compatible registered strategy against newly closed candles and writes simulated results only to that strategy's isolated `$10,000` demo ledger. This runner is an evidence-collection capability, not a lifecycle promotion: a strategy can remain `backtest` while its live demo runner says `RUNNING`. It never changes `scannerEligible`, `forward-paper`, or `realMoneyEligible`, never routes through an exchange adapter, and never mutates historical backtest ledgers. BananaGun stays event-replay only until live point-in-time candidate and safety snapshots exist.

- `LIVE_RESEARCH_ENABLED` - defaults to `true`; set `false` to pause all live demo research runners.
- `LIVE_RESEARCH_SYMBOL` - defaults to `BTCUSDT`.
- `LIVE_RESEARCH_TIMEFRAME` - defaults to `1h`. Applies to profiles that do not set their own: Trial 2 always watches 4h and 1D. See [test profiles](docs/trading-lab.md#test-profiles).
- `LIVE_RESEARCH_INTERVAL_MS` - polling cadence, defaults to `60000`. Only newly closed candles are evaluated and the last processed close is persisted across restarts.

Strategy-account GETs are observational: they read the runner's last persisted mark and cannot trigger SL/TP or change P&L. The runner force-refreshes raw klines before accepting a new finalized close. After downtime it replays missed bars only to manage an existing position, evaluates entries only on the newest finalized bar, and uses the same SL/TP exit contract as the backtester. Position records carry an execution owner, so Signal Bot and Live Scanner cannot mark live-research trades. Startup also refuses a paper-trading Live Scanner and Live Research claiming the same strategy account; disable one writer rather than combining two experiments in one wallet.

### On-Chain

- `DEFILLAMA_API_BASE_URL`, `DEFILLAMA_COINS_API_BASE_URL`, `DEFILLAMA_CHAIN`, `DEFILLAMA_COIN_CHAIN`.
- `ETHERSCAN_API_KEY`, `ETHERSCAN_KEY`, `ETHERSCAN_API_BASE_URL`, `ETHERSCAN_CHAIN_ID`.
- `COVALENT_API_KEY`, `COVALENT_KEY`, `COVALENT_API_BASE_URL`, `COVALENT_CHAIN_NAME`.
- `ONCHAIN_TRACKED_TOKENS`, `ONCHAIN_IGNORED_ADDRESSES`.
- `ONCHAIN_MODE` - `cheap` (default), `normal`, or `deep`; presets Covalent page counts/sizes, lookback, and cache TTL so overview refreshes don't burn credits. Individual `ONCHAIN_*` vars override the preset.
- `ONCHAIN_COOLDOWN_CACHE_MS` - how long to serve the cached overview while Covalent cools down after a 402/429. During that window tracked-token flows fall back to Etherscan when `ETHERSCAN_API_KEY` is set.
- Covalent tracked-token requests stop at the first budget error; token detail requests respect the same cooldown. `COVALENT_CREDIT_COOLDOWN_MS` and `COVALENT_RATELIMIT_COOLDOWN_MS` set minimum pauses, extended by the provider's `Retry-After`. An exhausted credit balance still requires replenishment or a provider reset; caching does not restore credits.
- `ONCHAIN_*` tuning values for lookbacks, page sizes, row counts, thresholds, and cache TTLs.
- `DEFILLAMA_TVL_API_BASE_URL` (default `https://api.llama.fi/`), `ONCHAIN_INTEL_CACHE_MS` (default 10 min), `ONCHAIN_INTEL_STALE_AFTER_MS` (default 1 h), `ONCHAIN_INTEL_REQUEST_TIMEOUT_MS` (default 15 s) - optional tuning for the On-Chain Intelligence card. No key is needed.

#### On-Chain Intelligence

The Overview card reads `GET /api/onchain/intelligence`, which wraps DefiLlama's free, keyless public endpoints (chain TVL history, stablecoin supply, DEX volume summaries) behind a provider adapter in `src/services/onchain-intelligence/`. The response is our own normalized schema, so a paid provider can be added later as another adapter without touching the UI. The existing `/api/onchain/overview` (transfer/wallet feed for `/onchain.html`) is unchanged.

- **Pulse** - deterministic, rules in `scoring.js` and echoed in the payload: stablecoin supply 7D (±0.5% / ±1.5%), DeFi TVL 7D (±3% / ±8%) and DEX volume 7D-over-prior-7D (±10% / ±25%) each score 0 / ±1 / ±2; the sum maps to Strong Expansion (≥4), Expansion (≥2), Neutral, Contraction (≤−2), Strong Contraction (≤−4). Needs at least two components. Context only; it never says LONG or SHORT.
- **Status** - `LIVE` (latest refresh succeeded), `CACHED` (refresh failed, serving a copy younger than `ONCHAIN_INTEL_STALE_AFTER_MS`), `STALE` (older), `UNAVAILABLE` (never fetched). The last good dataset is kept per section in `DATA_DIR/onchain-intelligence.json`, so it survives restarts. Missing values render `—`, never zero.

### Open Interest Intelligence

`/open-interest.html` (sidebar: TradeHunter → Screeners → Crypto Open Interest) reads `GET /api/open-interest` and `GET /api/open-interest/:symbol?interval=15m|1h|4h|1d`. The server calls public, keyless futures endpoints only — never TradingView or LuxAlgo — and the browser never talks to an exchange. Code lives in `src/services/open-interest/`.

- **Venues** - per asset, the first venue in `OPEN_INTEREST_PROVIDERS` (default `binance,bybit,okx,bitget`) that lists the symbol serves the whole row; venues are never summed for one asset. A geo-blocked, rate-limited or failing venue is benched for `OPEN_INTEREST_VENUE_COOLDOWN_MS` (default 5 min) and the next one answers. Bitget publishes current OI only, so its rows show changes as unavailable.
- **Changes** - OI change is computed in coins (15m resolution, 15m / 1h / 4h / 24h), so a price move alone never reads as leverage entering. Price change comes from the shared spot candle cache (`SignalScreenerService.getCandles`).
- **Price × OI** - Long buildup (P↑ OI↑), Short buildup (P↓ OI↑), Short covering (P↑ OI↓), Long unwind (P↓ OI↓), plus Leverage building/leaving when price is flat and Quiet below each horizon's noise floor (`classify.js`). Positioning interpretations, not signals.
- **Spikes** - the latest 1h OI change against the asset's own recent 1h changes (z ≥ 2.5 and ≥ 1%).
- **Confluence** - Directional Bias and Local Extremes come from the existing screener projections (`scanDirectionalBias` / `scanLocalExtremes`), not recomputed.
- **Universe** - the Open Interest column in Settings → Screeners (`openInterest` in `DATA_DIR/screener-settings.json`, seeded from the defaults on first boot). BTC is pinned first.
- **Missing and stale** - missing values are `null` and render `—`, never 0%. Totals and breadth report how many assets they cover. A row whose latest OI point is older than `OPEN_INTEREST_STALE_AFTER_MS` (default 45 min), or that is being served from the last good copy after a failed refresh, is marked STALE. `OPEN_INTEREST_CACHE_MS` (default 2 min) and `OPEN_INTEREST_REQUEST_TIMEOUT_MS` (default 8 s) tune caching and timeouts.
- **Not available** - liquidations (no free keyless feed); the detail panel links out to CoinGlass instead.

### Cross-Market Open Interest

`/cross-market-oi.html` (sidebar: TradeHunter → Screeners → Cross-Market Open Interest, next to the crypto page) compares futures across indexes, FX, metals, energy, rates and crypto on one elliptical plot. It is separate from the crypto OI screener at `/open-interest.html`; both pages stay. It reads `GET /api/cross-market-oi?lookback=1w|4w`, served from `src/services/cross-market-oi/`.

- **Source** - CFTC Commitments of Traders, Legacy Futures Only, from the CFTC Public Reporting API (`publicreporting.cftc.gov`, dataset `6dca-aqww`). Free and public domain; one request covers every market. Weekly only: positions as of Tuesday, published Friday. That is the Weekly timeframe.
- **Daily** - exchange open interest per trading session from Databento (paid; `DATABENTO_API_KEY`). Each market is requested by parent symbol from the `statistics` schema (e.g. `GLBX.MDP3` `GC.FUT`; DXY from `IFUS.IMPACT` `DX.FUT`), and open interest is summed across every listed expiry. Δ 1D compares with the previous session, Δ 5D with five sessions back. Exchanges publish OI once per session, so no 4h/8h figure exists for these markets. COT positioning is weekly only and is disabled on Daily. Without a key, Daily is greyed out with the reason and Weekly is unaffected. `CROSS_MARKET_OI_DAILY_STALE_AFTER_DAYS` (default 4) marks a series that stopped advancing; the last good daily copy is kept like the weekly one.
- **Metrics** - every row carries `metricType`. `OI` plots the % change in total open interest over 1 or 4 weekly reports; raw contract counts are never plotted across markets. `COT_NET_SPEC` plots net non-commercial (long − short) as a % of open interest. Neither claims to reproduce LuxAlgo's formula.
- **Markets** - `src/config/cross-market-oi.js`, keyed by CFTC contract market code. The default comparison is the reference six (BTC CME, DXY ICE, Gold COMEX, Natural Gas NYMEX, E-mini S&P 500, E-mini Russell 2000); viewers choose 3–8 (kept in their browser) or a whole asset class. Quarterly contracts inside three weeks of a Mar/Jun/Sep/Dec expiry are flagged ROLL.
- **What the number is** - `OI change, all expiries`: `((current − previous) / previous) × 100` of the CFTC's `open_interest_all` (every listed expiry combined) between two report dates. It is not front-month or continuous-contract (`ES1!`) OI, so it will not match a charting site's OI. Each row carries `observationDate`, `comparisonDate`, `retrievedAt`, `contractScope`, `valueStatus`/`statusReason`, `isStale`, `isFallback` and `identityVerified` (the CFTC report name is checked against `cftcName` in the config). ROLL covers any comparison touching a quarterly expiry window. Audit and validation steps: `docs/cross-market-oi-accuracy-audit.md`; `node scripts/oi-diagnostics.js --url <host> --cftc` prints the per-market trace and recomputes it from the CFTC directly.
- **Missing and stale** - a market absent from the report is `null` and leaves a gap in the shape, never 0. A market whose latest report is older than the others' is STALE. A report older than `CROSS_MARKET_OI_STALE_AFTER_DAYS` (default 11) is STALE. The last good report is saved to `DATA_DIR/cross-market-oi.json`; if the CFTC is unreachable the page shows it as CACHED.
- `CFTC_API_BASE_URL`, `CFTC_APP_TOKEN` (optional Socrata app token for a higher rate limit; server-side only), `CROSS_MARKET_OI_CACHE_MS` (default 1 h), `CROSS_MARKET_OI_REQUEST_TIMEOUT_MS` (default 15 s).

### RSI Matrix

`/rsi-matrix.html` (sidebar: TradeHunter → Screeners → RSI Matrix) shows RSI 14 on close for many markets across 1W / 1D / 4H / 1H at once, as a heatmap with columns = instruments and rows = timeframes plus AVG. It reads `GET /api/rsi-matrix` (`?force=1` is the Refresh button), served from `src/services/rsi-matrix/`.

- **Calculation** - the Signal Screener's own `rsi()` on closed bars only (`dropUnclosedCandle`). Cells use momentum bands (≥75 strong bullish … ≤25 strong bearish). AVG is the mean of every *enabled* timeframe and is reported only when all of them have a value; otherwise it shows `— (3/4)`. AVG ≥ 70 is flagged MTF overbought and ≤ 30 MTF oversold. These are RSI conditions, never BUY/SELL.
- **Instruments** - a registry separate from the Binance-only token universe: each row is a display label, a group (Cross-Market, Stablecoins & Dominance, Native Exchange Tokens), a provider and the provider's own symbol. Edited in **Settings → Screeners → RSI Matrix** (add, delete user rows, reorder, enable, relabel, change source, timeframes, reset) and saved to `DATA_DIR/rsi-matrix-settings.json`. A new or changed source is checked against its provider before it is saved; TradingView notation (`MEXC:MXUSDT`) and synthetic indices sent to an exchange are refused.
- **Providers** - Binance spot (through `SignalScreenerService.getCandles()`), Binance USDT-M perpetuals, MEXC, KuCoin, Coinbase, Kraken, Poloniex (public keyless candles); Yahoo Finance chart history for indices, yields, futures and DXY (Finnhub's free tier only serves quotes, not candles; 4H is rolled up from 1H on UTC boundaries); CoinGecko `market_chart` for stablecoin market caps (`CRYPTOCAP:*`); and a sampled **dominance** provider for USDT.D / USDC.D / BTC.D / TOTAL3. No free API serves dominance history, so the server records CoinGecko `/global` every 15 minutes into `DATA_DIR/rsi-matrix-dominance-history.json` (USDT.D also reads the existing `usdt-dominance-history.json`) and cuts bars from those observations; a timeframe reads "building history" until it has 15 consecutive bars.
- **Failure and caching** - every instrument × timeframe fails on its own; a missing value is `null` with a reason, never 0 and never a substitute market. Series are cached by provider + symbol + timeframe until just after the next bar close, failures for 3 minutes, and concurrent requests share one upstream call. A forced refresh is honoured at most once a minute across all viewers. No new environment variables.

### Market Matrix

`/tradehunter/market-matrix` (sidebar: TradeHunter → Market Matrix; `/market-matrix.html` and `/market-matrix` serve the same page) shows four charts side by side, drawn with a vendored copy of TradingView Lightweight Charts™ 4.2.3 (`public/assets/vendor/lightweight-charts/`, Apache-2.0). It reads `GET /api/market-matrix/config` and `GET /api/market-matrix/chart?symbol=BTC&tf=1h` (`&force=1` is a panel's Refresh), served from `src/services/market-matrix.js`.

- **Symbols** - panels are keyed by concept (`NQ`, `DXY`, `BTC`, `USDT.D`, …), mapped to a source and provider symbol in one place: `src/config/market-matrix.js`. Swapping a feed is an edit there, not in the page.
- **Sources** - crypto pairs are Binance spot klines through `SignalScreenerService.getCandles()` (the same BTCUSDT series the screeners use). DXY is the ICE US Dollar Index via Yahoo Finance `DX-Y.NYB`, never a proxy; SPX, NDX, US10Y, gold and oil also come from Yahoo, as do the CME E-mini futures `NQ=F` (Nasdaq-100, the top-left default: it tracks BTC more closely than the S&P and trades ~23h a day, so its 1H chart is not flat outside cash hours) and `ES=F` (S&P 500) (4H rolled up from 1H on UTC boundaries). TOTAL, TOTAL2/3 and the `.D` series come from the RSI Matrix's CoinGecko `/global` sampler (every 15 minutes, `DATA_DIR/rsi-matrix-dominance-history.json`), drawn as a line with gaps where nothing was sampled; 5m is not offered for them.
- **Integrity** - a failed feed, an unsupported timeframe, or a sampled series whose newest sample is more than 45 minutes old returns `available: false` with the reason, and the panel shows *Data unavailable* with nothing drawn. The source is named in every panel header (hover for the provider symbol).
- **Workspace** - per-panel symbol and timeframe (5m · 15m · 30m · 1H · 4H · 1D · 1W, default 1H), Sync timeframes, fullscreen and Reset layout. The workspace is stored in the browser (`localStorage`), not on the server. A workspace saved before NQ replaced TOTAL as the top-left default has that TOTAL moved to NQ once (`defaultsVersion` 2); the Overview card follows the same rule, and a TOTAL picked after that is kept. Panels publish crosshair and visible-range events on `window.MarketMatrix.bus` so synchronised crosshairs can be added later.
- **Caching** - series are cached per source + symbol + timeframe for 20 s – 5 min depending on timeframe (sampled series 60 s, failures 30 s). No new environment variables.

### KuCoin Live Trades

`/kucoin-live-trades.html` (sidebar: TradeHunter → Live Trades, kept outside Screeners because it is an execution tape, not a directional screener) reads `GET /api/kucoin-live-trades/stream?market=spot|futures&asset=BTC|ETH|SOL` (Server-Sent Events), plus `/snapshot`, `/symbols` and `/status`. Code lives in `src/services/kucoin-live-trades/`. Full architecture, formulas and limitations: [docs/kucoin-live-trades.md](docs/kucoin-live-trades.md).

- **Source** - KuCoin's public market-data WebSockets (`wss://x-push-spot.kucoin.com`, `wss://x-push-futures.kucoin.com`, `trade` channel). No API key; nothing can trade or touch an account. The server opens at most one socket per market, only while someone is watching, and `server.js` starts the service (never `createApp()`).
- **Symbols** - resolved from `GET https://api.kucoin.com/api/ua/v2/market/instrument`: BTC → `BTC-USDT` / `XBTUSDTM`. Futures quantity is contracts; notional uses the exchange's multiplier (0.001 BTC, 0.01 ETH, 0.1 SOL per contract at the time of writing).
- **Accuracy** - nanosecond times and 17-digit ids are parsed without rounding; notional uses exact decimal products; side is KuCoin's documented taker side (cross-checked against REST by `scripts/kucoin-live-trades-smoke.js`).
- **Honest windows** - 1m/5m/15m figures are marked partial until the server has been subscribed for the whole window without a reconnect. CVD is labelled with its session, restarts on market/pair change or Reset, and covers KuCoin only.
- `KUCOIN_LIVE_TRADES_ENABLED` (default `true`), `KUCOIN_SPOT_WS_URL`, `KUCOIN_FUTURES_WS_URL`, `KUCOIN_REST_BASE_URL`, `KUCOIN_LIVE_TRADES_STALE_AFTER_MS` (default 30 s), `KUCOIN_LIVE_TRADES_MAX_CLIENTS` (default 200). Uses Node's built-in `WebSocket` (Node 22+) or the `ws` package on older runtimes; behind an outbound proxy run Node ≥ 22.21 with `NODE_USE_ENV_PROXY=1`.

### YouTube Intelligence

`/youtube-v2.html` runs on a hybrid of the YouTube Data API v3 and YouTube's public RSS feeds. Per channel the service tries the API first (uploads plus live/upcoming state), falls back to RSS (uploads only, no key, but it needs a known `UC...` channel ID), and finally serves the last known good feed rather than blanking the page. It never scrapes `youtube.com/@handle` HTML — doing that is what used to break the page on Railway, where YouTube answers datacenter IPs with a consent interstitial instead of the channel document.

- `YOUTUBE_API_KEY` - YouTube Data API v3 key, from Google Cloud Console (enable **YouTube Data API v3**, then Credentials → API key; restrict it to that one API). **Server-side only** — it is never sent to the browser and is redacted from logs. Blank means uploads-only, with no live/upcoming detection.
- `YOUTUBE_CHANNEL_IDS` - optional handle → channel ID overrides, as JSON (`{"stockmoe":"UC..."}`) or `handle=UC...,handle=UC...`. Setting these saves an API call per handle and is what lets the RSS fallback work on a deploy with no key at all. Channel IDs can also be committed into `src/config/youtube-channels.js`.
- `YOUTUBE_MAX_VIDEOS_PER_CHANNEL`, `YOUTUBE_REQUEST_TIMEOUT_MS`.
- `GEMINI_SUMMARY_DAILY_LIMIT` caps on-demand video summary attempts at 20 per UTC day by default. Cached summaries are available without using the limit.
- `YOUTUBE_DAILY_API_BUDGET` and `YOUTUBE_LIVE_API_RESERVE` control the app’s daily estimated YouTube API units and the units reserved for batched live-status detection. The app counts outgoing requests and resets at midnight Pacific time. Other callers sharing the Google project are outside this count.
- `YOUTUBE_CHANNEL_ID_CACHE_MS`, `YOUTUBE_CHANNEL_META_CACHE_MS`, `YOUTUBE_UPLOADS_CACHE_MS`, `YOUTUBE_LIVE_CACHE_MS` - server-side cache TTLs. These are what keep a refreshing dashboard off the API.
- `YOUTUBE_QUOTA_COOLDOWN_MS` - how long to stop calling the API after it reports the daily quota is gone, so an exhausted key isn't re-hit on every refresh.
- `YOUTUBE_LIVE_SEARCH_ENABLED`, `YOUTUBE_LIVE_SEARCH_CACHE_MS` - opt-in live discovery through `search.list`. Off by default and best left off (see quota below).

**Quota.** The default YouTube Data API quota is 10,000 units/day. The request path uses only cheap endpoints: `channels.list` (1 unit, cached 24h), `playlistItems.list` (1 unit per channel, cached 10min), and a single batched `videos.list` (1 unit per 50 videos, cached 2min). Four channels therefore cost roughly 5 units per refresh cycle — a few thousand units a day even under constant refreshing. `search.list` costs **100 units per call** and is never used on the request path; enabling `YOUTUBE_LIVE_SEARCH_ENABLED` for four channels on a 30-minute TTL would cost ~19,000 units/day, so only turn it on with a raised quota.

To resolve the configured handles to permanent channel IDs once:

```bash
YOUTUBE_API_KEY=... node scripts/resolve-youtube-channels.js
```

It prints both a `src/config/youtube-channels.js` snippet and a ready-to-paste `YOUTUBE_CHANNEL_IDS` value.

**Gemini summaries.** Every finished upload has a **Summary** button (on its thumbnail, and as **Summarize** in the player bar) that opens a popup with a Gemini briefing: a TL;DR, timestamped key points, market calls and notable quotes. Clicking a `[mm:ss]` stamp plays the video from that point in the page's player. Gemini is used because its API takes a public YouTube URL as video input and watches the video itself, so no transcript is scraped and videos without captions still work. OpenAI, Claude and Grok cannot open a YouTube link. Summaries are cached per video on disk (`youtube-summaries.json` in `DATA_DIR`), so each video costs one Gemini call; **Regenerate** forces a fresh one. Generating needs the admin key (it spends credits); reading a saved summary does not. Private, age-restricted, region-locked and still-live videos cannot be summarized.

- `GEMINI_API_KEY` - Gemini API key from [Google AI Studio](https://aistudio.google.com/apikey). **Server-side only.** Blank means the popup says summaries are not configured.
- `GEMINI_MODEL` (default `gemini-flash-latest`, Google's alias for the current Flash model) - any Gemini model ID that supports video input.
- `GEMINI_SUMMARY_TIMEOUT_MS` (default 180000) - long videos take a minute or more to process.
- `GEMINI_SUMMARY_CACHE_MS` (default 30 days).

See `.env.example` for the full list.

### X Intelligence broadcasting

Each post card on `/x-intelligence.html` carries a **Broadcast** button. It opens a picker of Telegram channels, sends the post — heading, text, permalink, and its picture as a photo caption when it has one — to exactly the ones ticked, and reports per channel what landed.

The channels are ticked rather than assumed, which is the one difference from the farm bot's equivalent button. This dashboard's rooms are not interchangeable: the finance desk and the war room should not both receive every post.

- `X_BROADCAST_CHANNELS` - optional JSON array of labelled destinations:

  ```
  X_BROADCAST_CHANNELS=[{"label":"Market Desk","chatId":"-1001841650798","threadId":"6297"},{"label":"War Room","chatId":"-1001841650798","threadId":"75972"}]
  ```

  `threadId` targets a forum topic and is optional. When this is unset the picker falls back to `TELEGRAM_CHAT_IDS`, so an existing deploy gets a working button with no new configuration — the labels are just the raw ids until someone names them.

- `TELEGRAM_BOT_TOKEN` is what actually sends. `TELEGRAM_CHAT_IDS` is *not* required when `X_BROADCAST_CHANNELS` is set.
- **Settings → X Intelligence → Broadcast Channels** edits the list at runtime (label, chat id, optional topic id). A saved list is stored in `DATA_DIR/x-broadcast-channels.json` and replaces the environment's channels for this button only; **Reset to Environment** deletes it so `X_BROADCAST_CHANNELS` / `TELEGRAM_CHAT_IDS` apply again. Report auto-posts, the broadcast ledger and news routing are unaffected. Endpoints: `PUT /api/x/broadcast/channels` with `{ "channels": [...] }` and `POST /api/x/broadcast/channels/reset`, both admin-gated.

Both endpoints (`GET /api/x/broadcast/channels`, `POST /api/x/broadcast`) are admin-gated, for the same reason `/api/telegram/diagnose` is: the channel list names private chat and topic ids.

Two behaviours are worth knowing before relying on it:

- **A channel id names a destination, not a position or a label.** The browser remembers the last ticked channels, so relabelling "Market Desk" or reordering the list keeps each tick pointed at the same room.
- **A request naming a channel the server does not offer sends nothing at all**, rather than delivering to the rest. Reaching two rooms out of three silently is the failure this feature exists to prevent. A genuine partial delivery — Telegram accepting one and rejecting another — is reported per channel instead, with the failed one named.

Sends are not written to the Broadcast Ledger: it is built around news categories, per-category duplicate windows and receipts, and an X post carries none of those. The card remembers which posts this browser has already broadcast and marks them, but that is a convenience, not a guard — a deliberate resend into a second channel is a real thing to want, so the server does not refuse repeats.


### Sending a post to FarmClaw

Each post card also has a **FarmBot** button that queues the post directly in FarmBot Queue (you confirm the exact text first; no FarmClaw step) — see `docs/farmclaw-handoff.md`. Each post card also carries a **FarmClaw** button. One tap saves that post's link for delivery to the FarmClaw OpenClaw agent, with an explicit request to verify it and save a one-story FarmBot preview for human review. FarmBot's retired direct X-link intake is not used. Preview preparation, human approval and posting queue entries are separate milestones.

- **Direct push.** With `FARMCLAW_OPENCLAW_HOOKS_URL` and `FARMCLAW_OPENCLAW_HOOK_TOKEN` set (the agent's gateway `hooks` URL and token; `FARMCLAW_OPENCLAW_AGENT_ID` defaults to `farmclaw`), the dashboard posts the link to the gateway's `POST /hooks/agent` on tap. `FarmClaw ✓` means the gateway admitted a FarmClaw agent run for it; a rejection shows the gateway's exact error on the button. Setup is in [docs/farmclaw-handoff.md](docs/farmclaw-handoff.md#direct-push-recommended).
- **Waiting is not delivered.** Without the hook, the button shows `FarmClaw waiting` until a FarmClaw-side collector delivers it and posts a receipt. If no hook is configured and no collector has checked in, it shows `FarmClaw not connected`. The status explanation and delivery errors are visible on the card, including on mobile. A receipt always needs proof that the link reached the agent. It does not confirm a FarmBot queue entry.
- Taps are idempotent on the canonical post URL. A repeat tap returns the same handoff, re-queues a failed one, and leaves a received one as received.
- FarmClaw pulls with the existing `BROADCAST_LEDGER_API_KEY`; no new variable is needed. The contract is in [docs/farmclaw-handoff.md](docs/farmclaw-handoff.md).
- For a gateway the dashboard can't reach, FarmClaw's side runs `node scripts/farmclaw-collector.js watch` on its own host. It claims queued links, records each as a durable task in `FARMCLAW_INTAKE_FILE` (default `~/.farmclaw/intake.json`), starts a FarmClaw OpenClaw agent run for it through the gateway's `POST /hooks/agent` (`FARMCLAW_OPENCLAW_HOOKS_URL`, `FARMCLAW_OPENCLAW_HOOK_TOKEN`), or through a custom `FARMCLAW_DELIVER_CMD`, and sends the receipt only after the gateway admits the run. Until the collector runs with one of these, nothing reaches FarmClaw and links remain waiting on this dashboard.

`POST /api/farmclaw/handoffs` (`{ "url": "https://x.com/..." }`, owner session or admin key) queues a post; `POST /api/x/farmclaw` is kept as an alias. Earlier versions relayed the link through `TELEGRAM_BOT_TOKEN` to `FARMCLAW_TELEGRAM_CHAT` and reported success as soon as Telegram accepted it. FarmClaw never received those messages, because a bot's outbound message is not an inbound event for another bot or agent. `FARMCLAW_TELEGRAM_CHAT` is no longer read and can be removed.

### Railway Deployment

Railway reads `railway.toml` (start command, `/api/health` healthcheck) and takes every value above from the service's **Variables** tab — there is no `.env` file in the deployed image. For YouTube Intelligence, set `YOUTUBE_API_KEY` there; optionally add `YOUTUBE_CHANNEL_IDS` so the RSS fallback keeps working if the key is ever removed or exhausted. Railway restarts the service on a variable change, which also clears the in-memory caches. `DATA_DIR` should point at the mounted volume (usually `/app/data`) so resolved channel IDs survive restarts.

## Project Structure

```text
market-dashboard/
  public/
    *.html
    assets/
      js/
        sidebar.js        shared navigation
        screener-ui.js    shared chrome for the screener pages
        sections.js       collapsible section behavior
        ui.js             reusable UI HTML helpers
        overview.js       main dashboard renderer
      styles/
        components.css    reusable UI primitives
        overview.css      main dashboard layout
        command.css       command-page shell
  src/
    app.js                Express app composition
    config/env.js         environment parsing
    routes/               API routers
      directional-bias.js one screener projection: direction
      local-extremes.js   the other: location/exhaustion
      screener-settings.js  read the token matrix; admin-gated writes
      rsi-matrix.js       RSI Matrix + its settings; admin-gated writes
      market-matrix.js    TradeHunter Market Matrix chart feeds (read-only)
      kucoin-live-trades.js  KuCoin Live Trades: status, symbols, snapshot, SSE stream
    services/             provider clients and aggregation
      signal-screener.js  the confluence engine behind both screener pages
      screener-settings.js  which tokens each screener scans (DATA_DIR-backed)
      rsi-matrix-settings.js  RSI Matrix instruments/timeframes (DATA_DIR-backed)
      rsi-matrix/         multi-provider candles + RSI Matrix engine
      market-matrix.js    candles for the four-chart Market Matrix page
      kucoin-live-trades/ shared KuCoin public WebSockets, trade normalizer,
                          rolling order-flow aggregator, SSE fan-out
      local-extreme-engine.js  independent local top/bottom scoring
      screener-projections.js  reshapes one cached scan for either page
      trade-context.js    combines bias + extremes + patterns per tracked pair
      trade-execution.js  Active Trades levels, cautions and strength against BTC
      trading/            Trading Lab engines (ported from TraderClaw)
        config.js         risk policy, kill-switch thresholds, live-mode gates
        round.js          Python-compatible half-to-even rounding
        metrics.js        expectancy, profit factor, drawdown, R-multiples
        edge-gate.js      historical edge gate over closed-trade history
        checklist.js      kill switches and 0-100 setup scoring
        risk.js           ATR position sizing and stop/target levels
        paper-trader.js   paper execution with TP1/TP2 scale-outs
        backtest.js       bar replay over the paper-trading engine
        trading-lab.js    composition + Decision Engine bridge
        signal-bridge.js  Signal Bot transitions -> paper trades
        live-scanner.js   native Bitget candle feed + strategy loop
        trade-intent.js   raw strategy intent, with risk fields refused
        intent-handler.js one boundary: gated entries, ungated exits
    services/broadcast-ledger.js  broadcast receipts: dedupe, idempotency, reconciliation
    services/reporter-news-log.js  reporter news log: canonical-URL dedupe, workflow states, daily view
    services/broadcast-ingest.js  watches Telegram channels and auto-records what it sees
    middleware/ledger-auth.js     ledger API key guard (separate secret from ADMIN_API_KEY)
    middleware/rate-limit.js      in-process per-IP fixed-window limiter
    utils/                validators, errors, mappers
  docs/
    trading-lab.md        migration map and remaining work
    broadcast-ledger.md   receipt ledger: data model, endpoints, integrations
    reporter-news-log.md  reporter news log: intake contract, workflow, FarmBot linkage
    kucoin-live-trades.md KuCoin Live Trades: protocol, formulas, limits, smoke checklist
  scripts/
    lint.js
    build-check.js
    traderclaw-parity.js  JS vs Python engine comparison
    kucoin-live-trades-smoke.js  live KuCoin feed check (WS vs REST)
  .github/workflows/ci.yml
  AGENTS.md
```

## UI System Notes

- Shared navigation is generated by `public/assets/js/sidebar.js`.
- Overview v2 leads the sidebar with Overview in its dropdown, followed by Terminal Suite. Reporter Room is a separate top-level shortcut directly above Trades. The Reporter menu also links to the same Reporter Room.
- Shared loading, empty, error, badge, and skeleton helpers live in `public/assets/js/ui.js`.
- Shared visual primitives live in `public/assets/styles/components.css`.
- Keep pages dashboard-focused: dense, readable, dark-mode friendly, and responsive.

## Market Session

The chip at the top of the overview says which of Sydney, Tokyo, London and New
York is open, whether they overlap, and whether the forex week is closed. Those
hours live in `public/assets/js/trading-sessions.js`, loaded two ways on purpose:
a `<script>` tag ahead of `overview.js`, and a `require()` from
`src/routes/market-session.js`.

`GET /api/market-session`:

```json
{
  "now": "2026-09-10T14:00:00.000Z",
  "timezone": "UTC",
  "open": true,
  "weekend": false,
  "sessions": ["London", "New York"],
  "overlap": true,
  "label": "London + New York Session (Overlap)",
  "hours": [{ "name": "Sydney", "open": 22, "close": 7 }]
}
```

Everything is UTC. A trading session is not on anyone's local clock, and a caller
that converts it to one is reporting the wrong thing.

The chip still computes its own answer rather than fetching this — it is clock
arithmetic, and the header should not need the network to say what time it is.
The endpoint exists so Main Hub's Daily Dashboard does not restate the hours in
another repository.

## API Fallback Behavior

- `/api/overview` still returns fallback data when market providers are missing or rate-limited.
- On-chain overview degrades when Covalent is unavailable.
- On-Chain Intelligence serves its last good dataset (CACHED/STALE) when DefiLlama is down, and an UNAVAILABLE card, never a broken Overview, when it has none.
- Wallet/token detail endpoints require valid provider keys and should return clear service errors when unavailable.
- YouTube Intelligence prefers the YouTube Data API, falls back to RSS when the key is missing, rejected or out of quota, and serves the last known good feed when both are down. Live/upcoming detection needs the API key; without one the page shows uploads and says so.

## Roadmap

- Expand the automated test suite (the admin guard and public probes are covered; service-level coverage is still pending).
- Add a formatter once the repo is ready for broader mechanical changes.
- Extract more repeated card/link HTML into data-driven renderers.
- Add visual regression checks for core pages.
- Consider a TypeScript migration only after agreeing on a build pipeline and module boundary.

## FarmClaw durable preview view

Reporter Room includes a read-only list of previews stored in FarmBot. Configure
`FARMBOT_NEWS_API_URL` (HTTPS API origin), `FARMBOT_NEWS_READER_TOKEN` (distinct
read-only secret matching farmbot-api `NEWS_BATCH_READER_TOKEN`, at least 32
characters), and `FARMBOT_NEWS_APPROVAL_BASE_URL` (HTTPS FarmBot web origin).
Missing or invalid state shows an unavailable message and never enables approval.
The browser receives no service credential; review links open FarmBot's existing
Supabase login and `/news-batches/<id>` approval page. This dashboard stores no
second copy and accepts no preview approval/queue writes. Keep
`REPORTER_NEWS_APPROVER_KEY` separate, protected, and unavailable to FarmClaw.

## Today's Top 10 → FarmBot

`/briefings/top-10` gathers the day's Economics, Stocks and Crypto desks (phone
first, Reporter Room as backup). The Top 10 exists only after **⚡ Run News**
(admin key): it writes any desk that has no report yet today, then records the
Run in `DATA_DIR/top10-runs.json`, pinning the three desk reports it used. The
Run is refused (409, naming the desk) unless Economics, Stocks and Crypto all
have a numbered report from that same day. Without a recorded Run the page shows
no Top 10, and Log Top 10 and Send to FarmBot are refused.

**Send to FarmBot** (admin key) merges the Run's desks into one batch for approval:

1. One `OPENAI_API_KEY` call with web search ranks all stories, removes
   duplicates, writes post copy (≤270 characters, no links: FarmBot strips them)
   and names each source article.
2. Each article is fetched (https only, public addresses only, no bypassing
   paywalls or bot checks) and must be readable, dated within 48 hours and carry
   its own preview image; a vision call records what the image shows. Failures
   are skipped and the next-ranked story takes their place.
3. The batch `dashboard-top10-YYYY-MM-DD` (up to ten stories) is created on
   farmbot-api with `FARMBOT_NEWS_PREPARER_TOKEN` (the farmbot-api
   `NEWS_BATCH_PREPARER_TOKEN`). The preparer can't approve: open the link on the
   receipt, approve on FarmBot's News Preview page, then start the timers there.
4. The receipt is kept in `DATA_DIR/farmbot-top10-slips.json` and each story is
   logged in the Reporter News Log as `verified` (logging is not approval).
5. FarmBot then writes one engagement X post per story (`POST /news/v1/x-drafts`)
   with its own **Settings → AI & Generation**: the Grok provider, model and key,
   the post-writing prompt, post style and niche. Each draft is checked against
   its article (no invented numbers, tickers or quotes, no links, 280
   characters). The drafts are kept in `DATA_DIR/top10-x-drafts.json`; a drafting
   failure never fails the send.

Review the drafts in **News Reporter → ✍️ Top 10 X Drafts** (`/reporter.html#x-drafts`):
edit, approve or reject each one, then **Apply approved to FarmBot**. Approved
drafts replace those stories' text in a new revision of the same batch
(`supersedes`); the rest keep the batch text. The batch must still be the
revision the drafts were written from, and a batch already approved and queued
in FarmBot is never changed. You still approve the new revision in FarmBot
before anything is queued or posted. No new settings are needed; FarmBot must
include the X drafts update.

### Which desks go to Telegram

Settings → Telegram → News Category Routing has a **Website sends to Telegram**
switch per desk (Geopolitics, Economics, Stocks, Crypto; all on by default).
It decides what the Reporter Room's Broadcast, the scheduled newsroom and the
desk pages' **📣 Send to Telegram** may post; the groups and topics come from
the same card. Untick Economics, Stocks and Crypto when they go to FarmBot via
Today's Top 10, and Geopolitics alone goes to the Telegram groups. A desk page
sends the run it shows (looked up on the server) once; a repeat is recognized
by its ledger receipt and not resent.

A batch waiting for approval, or already queued, is never prepared twice for
the same Vancouver day; a rejected or expired one gets a new `-r2` run ID.
FarmBot must include the Top 10 update (`top10` in its capabilities).

## Main Hub macro calendar widget

`GET /api/macro/calendar` (also `HEAD`) exposes the same normalized schedule
used by the Newsroom Reporter's Macro Calendar. Main Hub uses this narrow,
read-only endpoint for its Media & Trends widget above Discord announcements.
By default it returns today's full schedule, the feed timezone, and explicit
quality/fallback flags. Provider URLs, credentials, errors, and unrelated overview data are
excluded. The endpoint is readable without a browser session, like
`/api/youtube/live`; other methods and neighbouring routes retain site auth.
All consumers share the provider snapshot cache (five minutes by default).
The existing Main Hub widget remains compatible; no new required settings.

## Public feeds for other sites (Archaeo)

`GET /api/public-feeds` lists the feeds other sites may show, and
`GET /api/public-feeds/youtube/:categoryId` and `GET /api/public-feeds/x/:templateId`
return one feed. Archaeo uses them to show YouTube Intelligence's
Underworld videos and X Intelligence's Conspiracy posts.

- Read-only and readable without a session (`GET`, `HEAD`, `OPTIONS`), with
  CORS for the origins in `PUBLIC_FEED_ORIGINS` (default `*`).
- Only allow-listed ids are served: `PUBLIC_FEED_YOUTUBE_CATEGORIES` (default
  `category:underworld`) and `PUBLIC_FEED_X_TEMPLATES` (default `conspiracy`).
  Any other id answers 404, so a new theme is never public by accident.
- Narrowed to display fields: video id, title, channel name and handle,
  thumbnail, date, live/upcoming state with viewer count or scheduled start,
  whether a summary is cached, and watch link; post text, image, link, date and
  account. No failure reasons, quota or provider state. Up to 60 videos, live
  and upcoming first, plus `liveDetection` so a page can tell "nothing is live"
  from "live state unknown".
- `GET /api/public-feeds/youtube/:categoryId/summaries/:videoId` returns a
  video's cached Gemini summary (text, date, truncated flag) or `null`. Only
  videos in that public feed are answered, and Gemini is never called:
  generating summaries stays admin-gated on `/api/youtube/summary`.
- New finished videos in those feeds are summarized in the background (newest
  first, one at a time, every 30 minutes) so Archaeo can show them:
  `PUBLIC_FEED_AUTO_SUMMARIES` a day (default 8, `0` turns it off), taken from
  `GEMINI_SUMMARY_DAILY_LIMIT` while always leaving
  `PUBLIC_FEED_SUMMARY_RESERVE` (default 5) for manual Summarize clicks. A
  video Gemini can't open is skipped for a day. Needs `GEMINI_API_KEY`.
- Same caches as the dashboard pages, served with `Cache-Control: max-age=300`.

## Resume videos on another device

YouTube Intelligence remembers where you stopped each video, on the server, so
opening it on another device continues from that point. A video watched to the
end (or stopped in its first few seconds) starts from the beginning. The last
1,000 videos are kept in `DATA_DIR/youtube-playback.json`.

- `GET`/`POST /api/youtube/playback/:videoId` (`{ seconds, duration }`) — owner
  session or admin key.
- `GET`/`POST /api/public-playback/:videoId` — the same positions for Archaeo's
  Media page, so a video paused in either app resumes in both. Every request
  needs the `X-Playback-Key` header equal to `YOUTUBE_PLAYBACK_SYNC_KEY`;
  without that variable the route answers 404 and Archaeo remembers positions
  per device only. CORS follows `PUBLIC_FEED_ORIGINS`; 120 requests a minute
  per client.

## Accurate macroeconomic calendar

The Reporter Room's Macro Calendar now uses dated provider events, with Local,
UTC and Eastern timezones, date/country/importance filters, forecast/previous/actual
values when supplied, and explicit live, stale and unavailable states. No sample
events are substituted for a quiet day or a failed provider.

Keep the existing `MACRO_CALENDAR_URL` Railway variable for a compatible feed.
See [calendar operations and provider evaluation](docs/macro-calendar.md) for the
JSON contract, optional Trading Economics adapter, cache/expiry policy, public
Main Hub endpoint, deployment audit evidence and trading safeguards.
