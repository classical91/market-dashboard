"use strict";

/**
 * Master News — cross-desk importance ranking.
 *
 * The four desks (Geopolitics, Economics, Stocks, Crypto) each save a ranked
 * Top 10. Master News used to be built in the browser by interleaving those
 * lists by their desk rank, so "#1 Crypto" always beat "#2 Economics" whatever
 * either story was about. This module replaces that with one deterministic,
 * explainable pipeline that runs on the server:
 *
 *   desk generations -> candidates -> normalize -> cross-desk dedupe
 *     -> score -> Top 10 -> Top 5 (the first five of that same Top 10)
 *
 * Everything here is string processing over reports that already exist. It
 * makes no AI call and no network call, so building or rebuilding a snapshot
 * costs nothing, and the same inputs with the same weights always produce the
 * same snapshot id and the same order. See docs/master-news.md.
 */

const path = require("path");
const crypto = require("crypto");
const { resolveDataDir } = require("../utils/data-dir");
const { withExclusiveLock, writeJsonAtomic, readJsonStore } = require("./json-file-lock");

const RANKING_VERSION = "master-news/1.0.0";
const DESK_ORDER = ["geopolitics", "economics", "markets", "crypto"];
const DESK_LABELS = { geopolitics: "Geopolitics", economics: "Economics", markets: "Stocks", crypto: "Crypto" };
// A desk report older than this, measured from the newest desk report in the
// same snapshot, is left out rather than ranked against fresher news.
const INPUT_WINDOW_MS = 48 * 60 * 60 * 1000;
const SNAPSHOT_CAP = 60;
const TIMEZONE = "America/Vancouver";

// Starting weights, not validated trading-signal weights. Overridable through
// MASTER_NEWS_WEIGHTS; any override is renormalized to sum to 1 and is stored
// on the snapshot, so a ranking can always be reproduced with what made it.
const DEFAULT_WEIGHTS = Object.freeze({
  marketImpact: 0.3,
  eventMagnitude: 0.25,
  crossMarketBreadth: 0.2,
  freshness: 0.15,
  sourceReliability: 0.1,
});

/* ----------------------------------------------------------------------------
 * Reference tables
 * ------------------------------------------------------------------------- */

// Each asset is only attached when one of its phrases appears in the story's
// own text; the matched phrase is kept as the evidence.
const ASSET_PATTERNS = [
  { asset: "SPY", assetClass: "equities", re: /\b(S&P\s?500|SPX|SPY|Wall Street|U\.?S\.? (?:stocks|equities))\b/i },
  { asset: "QQQ", assetClass: "equities", re: /\b(Nasdaq(?: 100| Composite)?|QQQ|NDX|tech stocks|megacap tech)\b/i },
  { asset: "DIA", assetClass: "equities", re: /\b(Dow Jones|Dow|DJIA)\b/ },
  { asset: "BTC", assetClass: "crypto", re: /\b(bitcoin|BTC)\b/i },
  { asset: "ETH", assetClass: "crypto", re: /\b(ether(?:eum)?|ETH)\b/i },
  { asset: "DXY", assetClass: "fx", re: /\b(DXY|dollar index|U\.?S\.? dollar|greenback)\b/i },
  { asset: "EURUSD", assetClass: "fx", re: /\b(EUR\/?USD|euro)\b/i },
  { asset: "USDJPY", assetClass: "fx", re: /\b(USD\/?JPY|yen)\b/i },
  { asset: "GOLD", assetClass: "commodities", re: /\b(gold|XAU(?:USD)?)\b/i },
  { asset: "OIL", assetClass: "commodities", re: /\b(crude|oil prices?|Brent|WTI|OPEC\+?)\b/i },
  { asset: "US10Y", assetClass: "rates", re: /\b(Treasur(?:y|ies)|10-year yields?|bond yields?|yields)\b/i },
];

// Words that make a story market-moving on its face. Tier 1 events move
// several asset classes on the day; tier 2 move a sector or one market.
const IMPACT_TIER_1 = [
  /\b(rate (?:cut|hike|decision)|cuts? (?:interest )?rates|raises? (?:interest )?rates|holds? rates|policy rate)\b/i,
  /\b(FOMC|Federal Reserve|the Fed|ECB|Bank of Japan|BoJ|Bank of England|BoE|PBOC|central bank)\b/i,
  /\b(CPI|inflation|nonfarm payrolls?|payrolls|jobs report|unemployment rate|GDP)\b/i,
  /\b(tariffs?|sanctions?|export (?:ban|controls?)|trade war|embargo)\b/i,
  /\b(invasion|missile strikes?|air ?strikes?|military escalation|declares? war|ceasefire)\b/i,
  /\b(default|bank failure|bailout|emergency (?:meeting|measures?))\b/i,
  /\b(Strait of Hormuz|Red Sea|Suez Canal|oil supply disruption)\b/i,
  /\b(spot (?:bitcoin|ether|ETH|BTC) ETF|ETF (?:approval|approved|outflows?|inflows?))\b/i,
];
const IMPACT_TIER_2 = [
  /\b(earnings|revenue|guidance|profit warning|quarterly results)\b/i,
  /\b(merger|acquisition|acquires?|buyout|IPO|antitrust|SEC|lawsuit)\b/i,
  /\b(regulat\w+|legislation|bill passes|executive order)\b/i,
  /\b(election|prime minister|president|parliament|coalition)\b/i,
  /\b(supply chain|shipping|chip(?:s| export))\b/i,
  /\b(hack|exploit|liquidations?|stablecoin|treasury holdings)\b/i,
];

const MAGNITUDE_WORDS = /\b(record|largest|biggest|historic|first (?:time )?since|unprecedented|crash(?:es|ed)?|plunge[sd]?|soar(?:s|ed)|surge[sd]?|tumble[sd]?|collapse[sd]?|all-time high|emergency)\b/i;

// Reliability tiers by registrable domain. Official sources and wire services
// first, established financial press next. Anything unknown gets a neutral
// score; a story with no attributable source gets the floor.
const SOURCE_TIERS = {
  1: [
    "reuters.com", "apnews.com", "bloomberg.com", "ft.com", "wsj.com",
    "federalreserve.gov", "ecb.europa.eu", "bls.gov", "bea.gov", "sec.gov", "treasury.gov",
    "imf.org", "worldbank.org", "oecd.org", "boj.or.jp", "bankofengland.co.uk", "un.org", "nato.int",
  ],
  2: [
    "cnbc.com", "marketwatch.com", "barrons.com", "economist.com", "nytimes.com", "washingtonpost.com",
    "bbc.com", "bbc.co.uk", "theguardian.com", "nikkei.com", "asia.nikkei.com", "scmp.com", "aljazeera.com",
    "coindesk.com", "theblock.co", "cointelegraph.com", "decrypt.co", "finance.yahoo.com", "investing.com",
    "politico.com", "axios.com", "foreignpolicy.com", "france24.com", "dw.com", "kyodonews.net",
  ],
};
const TIER_SCORE = { 1: 1, 2: 0.75, known: 0.5, none: 0.2 };

// Entities used to tell "the same event" from "a similar headline". Two
// stories that each name an entity from the same group, and share none of
// them, are about different things however alike their wording is.
const ENTITY_GROUPS = {
  centralBank: {
    fed: /\b(Fed|FOMC|Federal Reserve|Powell)\b/,
    ecb: /\b(ECB|European Central Bank|Lagarde)\b/,
    boj: /\b(BoJ|Bank of Japan|Ueda)\b/,
    boe: /\b(BoE|Bank of England|Bailey)\b/,
    pboc: /\b(PBOC|People's Bank of China)\b/,
    rba: /\b(RBA|Reserve Bank of Australia)\b/,
    boc: /\b(Bank of Canada)\b/,
    snb: /\b(SNB|Swiss National Bank)\b/,
  },
  // Desk kickers arrive in capitals ("UNITED KINGDOM — ..."), so names match
  // case-insensitively; two-letter codes stay case-sensitive so "us" and "eu"
  // inside ordinary words are not read as countries.
  country: {
    us: [/\b(United States|America|Washington)\b/i, /\b(U\.S\.|US|USA)\b/],
    china: [/\b(China|Chinese|Beijing)\b/i],
    eu: [/\b(Eurozone|euro area|European Union|Europe|Brussels)\b/i, /\bEU\b/],
    uk: [/\b(United Kingdom|Britain|British|London)\b/i, /\b(U\.K\.|UK)\b/],
    japan: [/\b(Japan|Japanese|Tokyo)\b/i],
    india: [/\b(India|Indian|New Delhi)\b/i],
    russia: [/\b(Russia|Russian|Moscow|Kremlin)\b/i],
    ukraine: [/\b(Ukraine|Ukrainian|Kyiv)\b/i],
    israel: [/\b(Israel|Israeli)\b/i],
    iran: [/\b(Iran|Iranian|Tehran)\b/i],
    taiwan: [/\b(Taiwan|Taiwanese|Taipei)\b/i],
    germany: [/\b(Germany|German|Berlin)\b/i],
    canada: [/\b(Canada|Canadian|Ottawa)\b/i],
    brazil: [/\b(Brazil|Brazilian)\b/i],
    korea: [/\b(South Korea|Korean|Seoul)\b/i],
  },
  crypto: {
    bitcoin: /\b(bitcoin|BTC)\b/i,
    ether: /\b(ether(?:eum)?|ETH)\b/i,
    solana: /\b(solana|SOL)\b/i,
    xrp: /\b(XRP|Ripple)\b/i,
  },
};

const STOPWORDS = new Set(
  ("the a an and or of to in on for with from by at as is are was were be been its it this that these those " +
    "after before over under into amid about than then new says said report reports reported week day today " +
    "why matters watch what sentiment bullish bearish neutral assets affected").split(" "),
);

/* ----------------------------------------------------------------------------
 * Small helpers
 * ------------------------------------------------------------------------- */

function sha(value, length = 16) {
  return crypto.createHash("sha256").update(String(value)).digest("hex").slice(0, length);
}

function clamp01(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.min(Math.max(value, 0), 1);
}

function round(value, places = 4) {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

function stripMarkdown(text) {
  return String(text || "")
    .replace(/\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/g, "$1")
    .replace(/\*\*/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeWeights(input) {
  const merged = { ...DEFAULT_WEIGHTS };
  if (input && typeof input === "object") {
    Object.keys(DEFAULT_WEIGHTS).forEach((key) => {
      const value = Number(input[key]);
      if (Number.isFinite(value) && value >= 0) merged[key] = value;
    });
  }
  const total = Object.values(merged).reduce((sum, value) => sum + value, 0);
  if (!(total > 0)) return { ...DEFAULT_WEIGHTS };
  return Object.fromEntries(Object.entries(merged).map(([key, value]) => [key, round(value / total, 6)]));
}

/** Parse MASTER_NEWS_WEIGHTS (JSON). A malformed value falls back to the defaults. */
function parseWeights(raw) {
  if (!raw) return { ...DEFAULT_WEIGHTS };
  try {
    return normalizeWeights(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_WEIGHTS };
  }
}

/**
 * The comparable form of a URL: lower-case host without "www.", no fragment,
 * no tracking parameters (utm_*, fbclid, gclid, ref, and the `utm_source=openai`
 * the web_search tool appends), no trailing slash. Returns null for anything
 * that is not an http(s) URL.
 */
function canonicalUrl(raw) {
  if (typeof raw !== "string" || !raw.trim()) return null;
  let url;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  url.hash = "";
  url.hostname = url.hostname.toLowerCase().replace(/^www\./, "");
  [...url.searchParams.keys()].forEach((key) => {
    if (/^utm_|^(fbclid|gclid|mc_cid|mc_eid|ref|ref_src|cmpid|smid|guccounter)$/i.test(key)) {
      url.searchParams.delete(key);
    }
  });
  url.searchParams.sort();
  const search = url.searchParams.toString();
  const pathname = url.pathname.replace(/\/+$/, "") || "";
  return `https://${url.hostname}${url.port ? `:${url.port}` : ""}${pathname}${search ? `?${search}` : ""}`;
}

/**
 * The URL as the browser would serialize it (quotes and spaces
 * percent-encoded), or null for anything that is not http(s). This is the
 * original link, preserved — only its encoding is made safe to put in an href.
 */
function safeHref(raw) {
  try {
    const url = new URL(String(raw).trim());
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

function sourceDomain(url) {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
}

function sourceTier(url) {
  const domain = sourceDomain(url);
  if (!domain) return "none";
  const matches = (list) => list.some((known) => domain === known || domain.endsWith(`.${known}`));
  if (matches(SOURCE_TIERS[1])) return 1;
  if (matches(SOURCE_TIERS[2])) return 2;
  return "known";
}

function vancouverDateKey(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/* ----------------------------------------------------------------------------
 * 1. Candidates — parse each desk report into structured stories
 * ------------------------------------------------------------------------- */

// Bullet labels the desk prompts use (src/services/reporter.js), plus the
// older plain labels still in saved reports. The house format puts emoji in
// front of some labels ("🔥 Why now:") and joins two on one line with " · "
// ("Assets: SPY · Sentiment: 🟢 Bullish"); both are handled before matching.
const LABELLED_LINE = /^(why it matters|why now|what to watch|watch|next|signal|risk|what happened|the fact|the move|assets?(?: affected)?|sentiment|tone|sources?|analysis|outlook|caution|title)\s*[:\-—–]\s*/i;
const FACT_LABELS = new Set(["what happened", "the fact", "the move"]);
const VIEW_LABELS = new Set(["why it matters", "why now", "what to watch", "watch", "next", "signal", "risk", "analysis", "outlook", "caution"]);
const LEADING_SYMBOLS = /^[\p{Extended_Pictographic}\p{Emoji_Presentation}\uFE0F\u200D\u20E3\s]+/u;
const SENTIMENT_EMOJI = { "🟢": "bullish", "🔴": "bearish", "⚪": "neutral" };
const INTERPRETIVE = /\b(could|may|might|likely|expected to|expects?|would|risk of|signals?|suggests?|outlook|watch for|implies|poised)\b/i;

/**
 * Split one desk report into story blocks. A block starts at a numbered
 * heading ("**#3 ...**", "3. ...", "#3 ..."); text before the first heading
 * (a dated banner, a title line) is not a story.
 */
function splitStories(content) {
  const lines = String(content || "").replace(/\r\n/g, "\n").split("\n");
  const blocks = [];
  let current = null;
  let offset = 0;
  lines.forEach((line) => {
    const trimmed = line.trim();
    const heading = /^(?:\*\*)?\s*#?\s*(\d{1,2})[.)]?\s+(?!\d)(.+)$/.exec(trimmed);
    if (heading && Number(heading[1]) >= 1 && Number(heading[1]) <= 20 && !/^[-•]/.test(trimmed)) {
      if (current) blocks.push(current);
      current = { rank: Number(heading[1]), lines: [trimmed], start: offset, end: offset + line.length };
    } else if (current && trimmed) {
      current.lines.push(trimmed);
      current.end = offset + line.length;
    }
    offset += line.length + 1;
  });
  if (current) blocks.push(current);
  return blocks;
}

function extractLinks(text) {
  const links = [];
  const seen = new Set();
  const push = (url, title) => {
    const canonical = canonicalUrl(url);
    if (!canonical || seen.has(canonical)) return;
    seen.add(canonical);
    links.push({ url: safeHref(url), canonicalUrl: canonical, title: title ? stripMarkdown(title).slice(0, 300) : null });
  };
  String(text || "").replace(/\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/g, (match, title, url) => {
    push(url, title);
    return match;
  });
  String(text || "").replace(/(?<!\()https?:\/\/[^\s)\]]+/g, (url) => {
    push(url.replace(/[.,;]+$/, ""), null);
    return url;
  });
  return links;
}

function stripSymbols(text) {
  return String(text || "").replace(LEADING_SYMBOLS, "").trim();
}

function readSentiment(body) {
  const word = /\b(bullish|bearish|neutral|mixed)\b/i.exec(body);
  if (word) return word[1].toLowerCase();
  const emoji = Object.keys(SENTIMENT_EMOJI).find((symbol) => body.includes(symbol));
  return emoji ? SENTIMENT_EMOJI[emoji] : null;
}

function parseStory(block) {
  const [headingLine, ...rest] = block.lines;
  let heading = stripMarkdown(headingLine).replace(/^#?\s*\d{1,2}[.)]?\s+/, "").trim();
  let region = null;
  const split = heading.split(/\s+[—–]\s+|\s+-\s+/);
  if (split.length > 1 && stripSymbols(split[0]).length <= 42) {
    // "🏦 US — Fed cuts…": the kicker's emoji is decoration, not a region.
    region = stripSymbols(split[0]) || null;
    heading = split.slice(1).join(" — ").trim();
  }
  heading = stripSymbols(heading);

  const reportedFacts = [];
  const interpretation = [];
  const marketEffects = [];
  const namedSources = [];
  let sentiment = null;
  let statedAssets = [];

  rest.forEach((raw) => {
    const line = stripMarkdown(raw.replace(/^[-•*]\s*/, ""));
    if (!line) return;
    // "Assets: SPY, QQQ · Sentiment: 🟢 Bullish" is two labelled parts.
    const parts = line.split(/\s+·\s+/).map(stripSymbols).filter(Boolean);
    parts.forEach((part, index) => {
      const label = LABELLED_LINE.exec(part);
      // A second part without its own label belongs to the first one.
      if (!label && index > 0) return;
      const body = label ? part.slice(label[0].length).trim() : part;
      const kind = label ? label[1].toLowerCase() : "";
      if (!body) return;
      if (kind === "title" && !heading) {
        heading = body;
      } else if (kind === "sentiment" || kind === "tone") {
        sentiment = readSentiment(body);
      } else if (kind.startsWith("asset")) {
        statedAssets = body.split(/[,;/]|\band\b/).map((item) => item.trim()).filter(Boolean).slice(0, 12);
        marketEffects.push(body);
      } else if (kind === "source" || kind === "sources") {
        body.split(/[,;]|\band\b/).map((item) => item.replace(/https?:\/\/\S+/g, "").trim())
          .filter((item) => item && item.length <= 80).forEach((item) => namedSources.push(item));
      } else if (FACT_LABELS.has(kind)) {
        reportedFacts.push(body);
      } else if (VIEW_LABELS.has(kind) || INTERPRETIVE.test(body)) {
        interpretation.push(body);
      } else {
        reportedFacts.push(body);
      }
    });
  });

  return {
    rank: block.rank,
    region,
    headline: heading.slice(0, 300),
    reportedFacts: reportedFacts.slice(0, 6),
    interpretation: interpretation.slice(0, 6),
    marketEffects,
    statedAssets,
    sentiment,
    namedSources: [...new Set(namedSources)].slice(0, 5),
    links: extractLinks(block.lines.join("\n")),
    start: block.start,
    end: block.end,
  };
}

/**
 * Attribute a desk's cited sources to the stories they belong to.
 *
 * A source belongs to a story when it is linked inline in the story's text,
 * or when the provider's citation annotation points inside the story's
 * character range. A cited source that cannot be placed stays on the desk
 * (`unattributedSources`) rather than being guessed onto a story.
 */
function attributeSources(stories, deskSources) {
  const placed = new Set();
  stories.forEach((story) => {
    const sources = new Map();
    story.links.forEach((link) => sources.set(link.canonicalUrl, link));
    (deskSources || []).forEach((source) => {
      const canonical = canonicalUrl(source && source.url);
      if (!canonical) return;
      const inline = sources.has(canonical);
      const inRange = Number.isFinite(source.startIndex) && source.startIndex >= story.start && source.startIndex <= story.end;
      if (inline || inRange) {
        placed.add(canonical);
        sources.set(canonical, {
          url: safeHref(source.url),
          canonicalUrl: canonical,
          title: source.title || (sources.get(canonical) || {}).title || null,
        });
      }
    });
    story.links.forEach((link) => placed.add(link.canonicalUrl));
    story.sources = [...sources.values()].map((source) => ({
      ...source,
      domain: sourceDomain(source.canonicalUrl),
      tier: sourceTier(source.canonicalUrl),
    }));
  });
  return (deskSources || [])
    .filter((source) => {
      const canonical = canonicalUrl(source && source.url);
      return canonical && !placed.has(canonical);
    })
    .map((source) => ({ url: safeHref(source.url), canonicalUrl: canonicalUrl(source.url), title: source.title || null }));
}

/**
 * Turn the desk generations into ranked-ready candidates. `generations` is one
 * entry per desk, shaped like a reporter generation-log entry.
 */
function buildCandidates(generations) {
  const candidates = [];
  const desks = [];
  (generations || []).forEach((generation) => {
    if (!generation || !DESK_ORDER.includes(generation.section) || !generation.content) return;
    const stories = splitStories(generation.content).map(parseStory);
    const unattributedSources = attributeSources(stories, generation.sources);
    desks.push({
      section: generation.section,
      label: DESK_LABELS[generation.section],
      generatedAt: generation.generatedAt,
      cycleId: generation.cycleId || null,
      model: generation.model || null,
      storyCount: stories.length,
      sourceCount: (generation.sources || []).length,
      unattributedSources,
    });
    stories.forEach((story) => {
      const text = [story.region, story.headline, ...story.reportedFacts, ...story.interpretation, ...story.marketEffects]
        .filter(Boolean)
        .join(" ");
      candidates.push({
        id: `cand_${sha(`${generation.section}|${generation.generatedAt}|${story.rank}|${story.headline}`)}`,
        section: generation.section,
        desk: DESK_LABELS[generation.section],
        deskRank: story.rank,
        generationRef: {
          section: generation.section,
          generatedAt: generation.generatedAt,
          cycleId: generation.cycleId || null,
        },
        region: story.region,
        headline: story.headline,
        reportedFacts: story.reportedFacts,
        interpretation: story.interpretation,
        marketEffects: story.marketEffects,
        statedAssets: story.statedAssets,
        sentiment: story.sentiment,
        sources: story.sources,
        // Publications the desk named ("Source: Reuters") without a link.
        // Kept for the reader; they are not verifiable citations.
        namedSources: story.namedSources || [],
        // When the story was collected. The desks do not yet report a
        // per-story publication or event time, so those stay null rather
        // than being copied from the collection time.
        collectedAt: generation.generatedAt,
        publishedAt: null,
        eventAt: null,
        text,
      });
    });
  });
  return { candidates, desks };
}

/* ----------------------------------------------------------------------------
 * 2. Normalize — the features dedupe and scoring read
 * ------------------------------------------------------------------------- */

function entitySignature(text) {
  const out = {};
  Object.entries(ENTITY_GROUPS).forEach(([group, entities]) => {
    out[group] = Object.entries(entities)
      .filter(([, patterns]) => [].concat(patterns).some((re) => re.test(text)))
      .map(([name]) => name);
  });
  // Tickers and multi-word proper nouns ("Nvidia", "Apple", "Strait of
  // Hormuz") that the fixed groups do not know about.
  const proper = new Set();
  (text.match(/\b[A-Z][a-zA-Z&]{2,}(?:\s+(?:of\s+)?[A-Z][a-zA-Z&]{2,})*\b/g) || []).forEach((token) => {
    const lower = token.toLowerCase();
    if (!STOPWORDS.has(lower)) proper.add(lower);
  });
  (text.match(/\$[A-Z]{1,5}\b|\b[A-Z]{2,5}\b(?=\))/g) || []).forEach((ticker) => proper.add(ticker.replace("$", "").toLowerCase()));
  out.proper = [...proper];
  return out;
}

function contentTokens(text) {
  return [...new Set(
    stripMarkdown(text)
      .toLowerCase()
      .replace(/https?:\/\/\S+/g, " ")
      .replace(/[^a-z0-9%.$ ]+/g, " ")
      .split(/\s+/)
      .filter((token) => token.length > 2 && !STOPWORDS.has(token)),
  )];
}

function figures(text) {
  return [...new Set((stripMarkdown(text).match(/[-+]?\$?\d+(?:\.\d+)?\s?(?:%|bp|bps|basis points|billion|trillion|bn|tn|million)/gi) || [])
    .map((value) => value.toLowerCase().replace(/\s+/g, "").replace("basispoints", "bp").replace(/bps$/, "bp")))];
}

/**
 * Assets the story itself names. `basis` says what backs each one: "reported"
 * when a heading or reported-fact line names it, "desk-view" when only the
 * desk's interpretation or "assets affected" line does — a possible effect,
 * not a reported one.
 */
function detectAssets(factText, viewText, statedAssets) {
  const found = new Map();
  const views = `${viewText} ${(statedAssets || []).join(" ")}`;
  ASSET_PATTERNS.forEach(({ asset, assetClass, re }) => {
    const reported = re.exec(factText);
    const viewed = reported ? null : re.exec(views);
    const match = reported || viewed;
    if (match && !found.has(asset)) {
      found.set(asset, { asset, assetClass, evidence: match[0], basis: reported ? "reported" : "desk-view" });
    }
  });
  // A ticker the desk listed under "Assets affected" is evidence too, even
  // when it is not one of the cross-market assets above. Its class is
  // unknown, so it does not count toward cross-market breadth.
  const known = new Set(ASSET_PATTERNS.map((pattern) => pattern.asset));
  (statedAssets || []).forEach((raw) => {
    const ticker = String(raw).trim().replace(/^\$/, "");
    if (!/^[A-Z][A-Z0-9.=^-]{0,9}$/.test(ticker) || known.has(ticker) || found.has(ticker)) return;
    found.set(ticker, { asset: ticker, assetClass: "stated", evidence: `Assets affected: ${raw}`, basis: "desk-view" });
  });
  return [...found.values()];
}

function normalizeCandidate(candidate) {
  const headlineText = [candidate.region, candidate.headline].filter(Boolean).join(" ");
  return {
    ...candidate,
    features: {
      entities: entitySignature(candidate.text),
      headlineEntities: entitySignature(headlineText),
      tokens: contentTokens(candidate.text),
      headlineTokens: contentTokens(headlineText),
      figures: figures(candidate.text),
      headlineFigures: figures(headlineText),
      urls: candidate.sources.map((source) => source.canonicalUrl),
    },
    assets: detectAssets(
      [candidate.region, candidate.headline, ...candidate.reportedFacts].filter(Boolean).join(" "),
      [...candidate.interpretation, ...candidate.marketEffects].join(" "),
      candidate.statedAssets,
    ),
  };
}

/* ----------------------------------------------------------------------------
 * 3. Cross-desk deduplication
 * ------------------------------------------------------------------------- */

function jaccard(a, b) {
  if (!a.length || !b.length) return 0;
  const setB = new Set(b);
  const overlap = a.filter((item) => setB.has(item)).length;
  return overlap / (new Set([...a, ...b]).size || 1);
}

function disjointWithinGroup(a, b) {
  return ["centralBank", "crypto", "country"].some((group) => {
    const left = a[group];
    const right = b[group];
    return left.length && right.length && !left.some((item) => right.includes(item));
  });
}

/**
 * Whether two candidates report the same underlying event.
 *
 * A shared canonical source URL is the strongest signal and is enough on its
 * own. Otherwise the stories must be about the same actors (central bank,
 * country, crypto asset or named entities) and describe them alike — wording alone is
 * never enough, which is what keeps "Fed holds rates" and "ECB holds rates"
 * apart. Conflicting headline figures ("cuts 25bp" vs "cuts 50bp") also keep
 * two stories apart.
 */
function sameEvent(a, b) {
  const sharedUrl = a.features.urls.some((url) => b.features.urls.includes(url));
  if (sharedUrl) return { same: true, reason: "shared-canonical-url" };

  const ea = a.features.headlineEntities;
  const eb = b.features.headlineEntities;
  if (disjointWithinGroup(ea, eb)) return { same: false, reason: "different-actors" };
  const fa = a.features.headlineFigures;
  const fb = b.features.headlineFigures;
  if (fa.length && fb.length && !fa.some((value) => fb.includes(value))) {
    return { same: false, reason: "different-figures" };
  }

  const actorsA = [...new Set([...ea.centralBank, ...ea.crypto, ...ea.country, ...ea.proper])];
  const actorsB = [...new Set([...eb.centralBank, ...eb.crypto, ...eb.country, ...eb.proper])];
  const actorOverlap = jaccard(actorsA, actorsB);
  const headlineOverlap = jaccard(a.features.headlineTokens, b.features.headlineTokens);
  const bodyOverlap = jaccard(a.features.tokens, b.features.tokens);
  const figureOverlap = jaccard(a.features.figures, b.features.figures);

  const sharesActor = actorsA.some((actor) => actorsB.includes(actor));
  if (!sharesActor) return { same: false, reason: "no-shared-actor" };
  if (actorOverlap >= 0.5 && (headlineOverlap >= 0.3 || bodyOverlap >= 0.3)) {
    return { same: true, reason: "same-actors-same-description" };
  }
  if (figureOverlap >= 0.5 && headlineOverlap >= 0.25) return { same: true, reason: "same-figures" };
  return { same: false, reason: "insufficient-overlap" };
}

/**
 * Group candidates into events. Order is deterministic (desk order, then desk
 * rank), and each candidate joins the first event it matches.
 */
function clusterEvents(candidates) {
  const ordered = [...candidates].sort(
    (a, b) => DESK_ORDER.indexOf(a.section) - DESK_ORDER.indexOf(b.section) || a.deskRank - b.deskRank || a.id.localeCompare(b.id),
  );
  const clusters = [];
  ordered.forEach((candidate) => {
    let joined = null;
    for (const cluster of clusters) {
      // Within one desk the desk already ranked distinct stories; only a
      // shared source URL merges two of its own items.
      const verdicts = cluster.members.map((member) => ({
        member,
        verdict: sameEvent(member, candidate),
      }));
      const match = verdicts.find(({ member, verdict }) =>
        verdict.same && (member.section !== candidate.section || verdict.reason === "shared-canonical-url"));
      if (match) {
        joined = cluster;
        cluster.mergeReasons.push({ candidateId: candidate.id, matchedId: match.member.id, reason: match.verdict.reason });
        break;
      }
    }
    if (joined) joined.members.push(candidate);
    else clusters.push({ members: [candidate], mergeReasons: [] });
  });
  return clusters;
}

/** Fold one cluster into a single story without losing sources or distinctions. */
function mergeCluster(cluster) {
  const members = cluster.members;
  // The lead is the most detailed report of the event, so the merged story
  // reads from the fullest account rather than the first desk alphabetically.
  const lead = [...members].sort(
    (a, b) => (b.reportedFacts.length + b.sources.length) - (a.reportedFacts.length + a.sources.length) ||
      DESK_ORDER.indexOf(a.section) - DESK_ORDER.indexOf(b.section) || a.deskRank - b.deskRank,
  )[0];

  const sources = new Map();
  const assets = new Map();
  const facts = [];
  const interpretation = [];
  const marketEffects = [];
  const namedSources = [];
  const seenLine = new Set();
  const pushUnique = (list, line) => {
    const key = contentTokens(line).sort().join(" ");
    if (!key || seenLine.has(key)) return;
    seenLine.add(key);
    list.push(line);
  };
  [lead, ...members.filter((member) => member !== lead)].forEach((member) => {
    member.sources.forEach((source) => {
      if (!sources.has(source.canonicalUrl)) sources.set(source.canonicalUrl, { ...source, reportedBy: [member.section] });
      else if (!sources.get(source.canonicalUrl).reportedBy.includes(member.section)) {
        sources.get(source.canonicalUrl).reportedBy.push(member.section);
      }
    });
    member.assets.forEach((asset) => {
      // Another desk reporting the asset as fact upgrades a desk-view mention.
      const existing = assets.get(asset.asset);
      if (!existing || (existing.basis !== "reported" && asset.basis === "reported")) assets.set(asset.asset, asset);
    });
    (member.namedSources || []).forEach((name) => {
      if (!namedSources.some((known) => known.toLowerCase() === name.toLowerCase())) namedSources.push(name);
    });
    member.reportedFacts.forEach((line) => pushUnique(facts, line));
    member.interpretation.forEach((line) => pushUnique(interpretation, line));
    member.marketEffects.forEach((line) => pushUnique(marketEffects, line));
  });

  const sections = [...new Set(members.map((member) => member.section))].sort(
    (a, b) => DESK_ORDER.indexOf(a) - DESK_ORDER.indexOf(b),
  );
  return {
    id: `evt_${sha(members.map((member) => member.id).sort().join("|"))}`,
    headline: lead.headline,
    region: lead.region,
    category: lead.section,
    categoryLabel: DESK_LABELS[lead.section],
    sections,
    candidateIds: members.map((member) => member.id),
    // Each desk's own wording of the event, kept so a merged story does not
    // erase how another desk framed it.
    variants: members.map((member) => ({
      candidateId: member.id,
      section: member.section,
      deskRank: member.deskRank,
      headline: member.headline,
      sentiment: member.sentiment,
    })),
    mergeReasons: cluster.mergeReasons,
    reportedFacts: facts.slice(0, 8),
    interpretation: interpretation.slice(0, 6),
    marketEffects: marketEffects.slice(0, 4),
    assets: [...assets.values()],
    sentiments: [...new Set(members.map((member) => member.sentiment).filter(Boolean))],
    sources: [...sources.values()],
    namedSources: namedSources.slice(0, 5),
    collectedAt: members.map((member) => member.collectedAt).sort().slice(-1)[0] || null,
    publishedAt: null,
    eventAt: null,
    text: members.map((member) => member.text).join(" "),
    bestDeskRank: Math.min(...members.map((member) => member.deskRank)),
  };
}

/* ----------------------------------------------------------------------------
 * 4. Scoring
 * ------------------------------------------------------------------------- */

// A percentage only measures magnitude when it is a move ("jumps 6%", "up
// 2.1%", "a 4% drop"), never a level ("holds rates at 2.00%", "inflation of
// 3.1%"), or every rate decision would read as a large event.
const MOVE_VERB = "(?:jump|jumps|jumped|rise|rises|rose|fall|falls|fell|drop|drops|dropped|gain|gains|gained|lose|loses|lost|climb|climbs|climbed|surge|surges|surged|plunge|plunges|plunged|slump|slumps|slumped|soar|soars|soared|tumble|tumbles|tumbled|rally|rallies|rallied|sink|sinks|sank|slide|slides|slid|up|down)";
const PCT_MOVE = new RegExp(`\\b${MOVE_VERB}\\s+(?:by\\s+|as much as\\s+|nearly\\s+|about\\s+)?([-+]?\\d+(?:\\.\\d+)?)\\s?%|([-+]?\\d+(?:\\.\\d+)?)\\s?%\\s+(?:gain|drop|rise|fall|jump|decline|move|slump|rally|surge|plunge)`, "gi");
const NO_CHANGE = /\b(holds?|held|unchanged|steady|in line|as expected|keeps? .{0,20}unchanged|pauses?)\b/i;

function largestFigure(text) {
  let largestPct = 0;
  let largestBp = 0;
  let largestUsdBn = 0;
  let match;
  PCT_MOVE.lastIndex = 0;
  while ((match = PCT_MOVE.exec(text))) {
    largestPct = Math.max(largestPct, Math.abs(parseFloat(match[1] || match[2])));
  }
  (text.match(/\d+(?:\.\d+)?\s?(?:bp|bps|basis points)/gi) || []).forEach((value) => {
    largestBp = Math.max(largestBp, parseFloat(value));
  });
  (text.match(/\$\s?\d+(?:\.\d+)?\s?(?:billion|bn|trillion|tn)/gi) || []).forEach((value) => {
    const amount = parseFloat(value.replace(/[$\s]/g, ""));
    largestUsdBn = Math.max(largestUsdBn, /trillion|tn/i.test(value) ? amount * 1000 : amount);
  });
  return { largestPct, largestBp, largestUsdBn };
}

function scoreStory(story, { asOf }) {
  const text = story.text;
  const tier1 = IMPACT_TIER_1.filter((re) => re.test(text)).length;
  const tier2 = IMPACT_TIER_2.filter((re) => re.test(text)).length;
  const directional = story.sentiments.some((value) => value === "bullish" || value === "bearish");
  const marketImpact = clamp01((tier1 ? 0.55 + 0.15 * Math.min(tier1 - 1, 2) : tier2 ? 0.35 + 0.1 * Math.min(tier2 - 1, 2) : 0.15) +
    (directional ? 0.1 : 0));

  const { largestPct, largestBp, largestUsdBn } = largestFigure(text);
  const pctScore = largestPct >= 10 ? 1 : largestPct >= 5 ? 0.8 : largestPct >= 2 ? 0.6 : largestPct >= 0.5 ? 0.4 : 0;
  const bpScore = largestBp >= 50 ? 0.9 : largestBp >= 25 ? 0.7 : largestBp > 0 ? 0.5 : 0;
  const usdScore = largestUsdBn >= 100 ? 1 : largestUsdBn >= 10 ? 0.75 : largestUsdBn >= 1 ? 0.5 : 0;
  const wordScore = MAGNITUDE_WORDS.test(text) ? 0.6 : 0;
  const raw = Math.max(pctScore, bpScore, usdScore, wordScore, 0.2);
  // "Holds", "unchanged", "in line": a decision that changed nothing is real
  // news, but not a large event, unless the story also reports a real move.
  const noChange = NO_CHANGE.test(story.headline) && !pctScore && !bpScore;
  const eventMagnitude = clamp01(noChange ? Math.min(raw, 0.3) : raw);

  const classes = new Set(story.assets.map((asset) => asset.assetClass).filter((assetClass) => assetClass !== "stated"));
  const crossMarketBreadth = clamp01(classes.size / 4);

  const at = new Date(story.eventAt || story.publishedAt || story.collectedAt).getTime();
  const ageMs = Number.isFinite(at) ? Math.max(asOf - at, 0) : INPUT_WINDOW_MS;
  const freshness = clamp01(1 - ageMs / INPUT_WINDOW_MS);

  // The best source, not the number of sources: five outlets repeating one
  // wire story is one story, and must not outrank a single primary release.
  const best = story.sources.reduce((top, source) => Math.max(top, TIER_SCORE[source.tier] || TIER_SCORE.known), 0);
  // A publication named in the text but not linked or cited is weaker
  // evidence than a citation, and never counts above a known outlet.
  const named = (story.namedSources || []).length ? TIER_SCORE.known : 0;
  const sourceReliability = story.sources.length ? Math.max(best, named) : named || TIER_SCORE.none;

  return {
    factors: {
      marketImpact: round(marketImpact),
      eventMagnitude: round(eventMagnitude),
      crossMarketBreadth: round(crossMarketBreadth),
      freshness: round(freshness),
      sourceReliability: round(sourceReliability),
    },
    evidence: {
      impactSignals: { tier1, tier2, directionalSentiment: directional },
      largestFigure: { percent: largestPct, basisPoints: largestBp, usdBillions: largestUsdBn },
      noChangeEvent: noChange,
      assetClasses: [...classes].sort(),
      ageHours: round(ageMs / 3600000, 2),
      bestSourceTier: story.sources.length ? story.sources.map((source) => source.tier).sort()[0] : "none",
    },
  };
}

const FACTOR_LABELS = {
  marketImpact: "market impact",
  eventMagnitude: "event magnitude",
  crossMarketBreadth: "cross-market breadth",
  freshness: "freshness",
  sourceReliability: "source reliability",
};

function explain(story, factors, weights) {
  const contributions = Object.keys(weights)
    .map((key) => ({ key, value: factors[key] * weights[key] }))
    .sort((a, b) => b.value - a.value);
  const drivers = contributions.slice(0, 2).map((entry) => FACTOR_LABELS[entry.key]);
  const assets = story.assets.map((asset) => asset.asset);
  const parts = [];
  parts.push(`Ranked on ${drivers.join(" and ")}.`);
  if (assets.length) parts.push(`Text names ${assets.join(", ")}.`);
  // The desk's own "why it matters" line is interpretation, and is labelled
  // as such rather than presented as a finding of this engine.
  const deskView = story.interpretation[0];
  if (deskView) parts.push(`Desk view: ${deskView}`);
  if (story.sections.length > 1) {
    parts.push(`Also covered by ${story.sections.filter((section) => section !== story.category).map((section) => DESK_LABELS[section]).join(", ")}.`);
  }
  if (!story.sources.length) {
    parts.push((story.namedSources || []).length
      ? `Source named but not linked: ${story.namedSources.join(", ")}.`
      : "No source citation was attributed to this story.");
  }
  return {
    whyItMatters: parts.join(" ").slice(0, 600),
    rationale: contributions.map((entry) => `${FACTOR_LABELS[entry.key]} ${round(factors[entry.key], 2)}×${round(weights[entry.key], 2)}`).join(" + "),
  };
}

/* ----------------------------------------------------------------------------
 * Pipeline
 * ------------------------------------------------------------------------- */

/**
 * Pick each desk's input generation: the newest entry per desk, then drop
 * desks that are more than 48 hours older than the freshest desk.
 */
function selectInputs(generations) {
  const latest = new Map();
  (generations || []).forEach((entry) => {
    if (!entry || !DESK_ORDER.includes(entry.section) || !entry.content) return;
    // A crypto entry with no promptId was written when the Crypto desk was
    // still the Emerging Tokens list. Token discovery is not news, so it is
    // not ranked against news.
    if (entry.section === "crypto" && !entry.promptId) return;
    const current = latest.get(entry.section);
    if (!current || new Date(entry.generatedAt) > new Date(current.generatedAt)) latest.set(entry.section, entry);
  });
  const entries = DESK_ORDER.map((section) => latest.get(section)).filter(Boolean);
  if (!entries.length) return { inputs: [], stale: [], asOf: null };
  const asOf = Math.max(...entries.map((entry) => new Date(entry.generatedAt).getTime()));
  const inputs = [];
  const stale = [];
  entries.forEach((entry) => {
    if (asOf - new Date(entry.generatedAt).getTime() > INPUT_WINDOW_MS) {
      stale.push({ section: entry.section, generatedAt: entry.generatedAt });
    } else {
      inputs.push(entry);
    }
  });
  return { inputs, stale, asOf };
}

/**
 * Build a Master News snapshot from desk generations. Pure: the output depends
 * only on `generations` and `weights`, never on the wall clock — the snapshot's
 * reference time is the newest input's generation time.
 */
function buildMasterNews(generations, { weights = DEFAULT_WEIGHTS, limit = 10 } = {}) {
  const resolvedWeights = normalizeWeights(weights);
  const { inputs, stale, asOf } = selectInputs(generations);
  const inputRefs = inputs.map((entry) => ({
    section: entry.section,
    generatedAt: entry.generatedAt,
    cycleId: entry.cycleId || null,
    model: entry.model || null,
    contentHash: sha(entry.content, 24),
  }));
  const inputHash = sha(JSON.stringify(inputRefs), 24);
  const id = `mns_${sha(`${RANKING_VERSION}|${inputHash}|${JSON.stringify(resolvedWeights)}`, 20)}`;

  const { candidates, desks } = buildCandidates(inputs);
  const normalized = candidates.map(normalizeCandidate);
  const clusters = clusterEvents(normalized);
  const events = clusters.map(mergeCluster);

  const scored = events.map((story) => {
    const { factors, evidence } = scoreStory(story, { asOf });
    const score = Object.keys(resolvedWeights).reduce((sum, key) => sum + factors[key] * resolvedWeights[key], 0);
    const explanation = explain(story, factors, resolvedWeights);
    const { text, ...rest } = story;
    return { ...rest, score: round(score), importance: Math.round(score * 100), factors, evidence, ...explanation };
  });

  // Deterministic order: score, then freshness, then the better desk rank,
  // then desk order, then id. No randomness and no clock.
  scored.sort(
    (a, b) => b.score - a.score || b.factors.freshness - a.factors.freshness ||
      a.bestDeskRank - b.bestDeskRank || DESK_ORDER.indexOf(a.category) - DESK_ORDER.indexOf(b.category) ||
      a.id.localeCompare(b.id),
  );
  scored.forEach((story, index) => { story.rank = index + 1; });

  const cap = Math.min(Math.max(parseInt(limit, 10) || 10, 1), 20);
  const top10 = scored.slice(0, cap);
  const top5 = top10.slice(0, 5);
  const sourceSet = new Set();
  desks.forEach((desk) => desk.unattributedSources.forEach((source) => sourceSet.add(source.canonicalUrl)));
  scored.forEach((story) => story.sources.forEach((source) => sourceSet.add(source.canonicalUrl)));

  return {
    id,
    rankingVersion: RANKING_VERSION,
    weights: resolvedWeights,
    asOf: asOf ? new Date(asOf).toISOString() : null,
    reportDate: asOf ? vancouverDateKey(asOf) : null,
    timezone: TIMEZONE,
    inputHash,
    inputs: inputRefs,
    staleInputs: stale,
    desks: desks.map((desk) => ({ ...desk, candidateCount: candidates.filter((c) => c.section === desk.section).length })),
    counts: {
      desksExpected: DESK_ORDER.length,
      desksUsed: inputs.length,
      candidates: candidates.length,
      duplicatesMerged: candidates.length - events.length,
      uniqueStories: events.length,
      sources: sourceSet.size,
    },
    // Candidate ids per ranked story, so any rank can be traced back to the
    // desk entries it was built from.
    inputIds: candidates.map((candidate) => candidate.id),
    stories: top10,
    top10: top10.map((story) => story.id),
    top5: top5.map((story) => story.id),
    aiCalls: 0,
  };
}

/* ----------------------------------------------------------------------------
 * Durable snapshots
 * ------------------------------------------------------------------------- */

class MasterNewsStore {
  constructor({ dataDir, logger = console, cap = SNAPSHOT_CAP } = {}) {
    this._file = path.join(dataDir || resolveDataDir(), "master-news-snapshots.json");
    this._logger = logger;
    this._cap = cap;
    this._lockState = { depth: 0 };
  }

  _read() {
    // Fails closed on an unreadable file, like the other JSON stores: an
    // empty read here would let the next save overwrite the history.
    const parsed = readJsonStore(this._file, this._logger, "[MasterNews]");
    return Array.isArray(parsed && parsed.snapshots) ? parsed.snapshots : [];
  }

  _write(snapshots) {
    writeJsonAtomic(this._file, { version: 1, snapshots: snapshots.slice(0, this._cap) }, this._logger, "[MasterNews]");
  }

  /**
   * Save a snapshot unless one with the same id exists. The id covers the
   * ranking version, the exact inputs and the weights, so saving the same
   * ranking twice is a no-op and returns the stored copy.
   */
  save(snapshot) {
    return withExclusiveLock(
      this._file,
      this._lockState,
      () => {
        const snapshots = this._read();
        const existing = snapshots.find((entry) => entry.id === snapshot.id);
        if (existing) return { snapshot: existing, created: false };
        const stored = { ...snapshot, generatedAt: new Date().toISOString() };
        this._write([stored, ...snapshots]);
        return { snapshot: stored, created: true };
      },
      { busyMessage: "Master News store is busy; retry the request." },
    );
  }

  latest() {
    return this._read()[0] || null;
  }

  get(id) {
    return this._read().find((entry) => entry.id === id) || null;
  }

  list({ limit = 20 } = {}) {
    const cap = Math.min(Math.max(parseInt(limit, 10) || 20, 1), SNAPSHOT_CAP);
    return this._read().slice(0, cap).map(({ stories, inputIds, ...summary }) => summary);
  }
}

class MasterNewsService {
  constructor({ reporterService, store, weights, logger = console } = {}) {
    this._reporter = reporterService;
    this._store = store;
    this._weights = normalizeWeights(weights);
    this._logger = logger;
  }

  get weights() {
    return { ...this._weights };
  }

  _generations() {
    return this._reporter ? this._reporter.listGenerations({ limit: 200 }) : [];
  }

  /**
   * The current snapshot. Rebuilds — deterministically, with no AI call —
   * when the desk inputs have changed since the stored one, so every reader
   * sees the same ranking for the same saved desks.
   */
  current() {
    const built = buildMasterNews(this._generations(), { weights: this._weights });
    const latest = this._store.latest();
    if (latest && latest.id === built.id) return latest;
    if (!built.inputs.length) return built;
    return this._store.save(built).snapshot;
  }

  rebuild() {
    try {
      const built = buildMasterNews(this._generations(), { weights: this._weights });
      if (!built.inputs.length) return { snapshot: built, created: false };
      return this._store.save(built);
    } catch (err) {
      this._logger.error?.(`[MasterNews] rebuild failed: ${err.message}`);
      return { snapshot: null, created: false, error: err.message };
    }
  }

  get(id) {
    return this._store.get(id);
  }

  list(options) {
    return this._store.list(options);
  }
}

module.exports = {
  RANKING_VERSION,
  DEFAULT_WEIGHTS,
  MasterNewsService,
  MasterNewsStore,
  buildMasterNews,
  buildCandidates,
  canonicalUrl,
  normalizeWeights,
  parseWeights,
  sameEvent,
  normalizeCandidate,
  splitStories,
  sourceTier,
  vancouverDateKey,
};
