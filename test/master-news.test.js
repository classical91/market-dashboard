"use strict";

// Master News ranks the four desks' stories against each other. These pin what
// makes the ranking worth trusting: it is deterministic, it merges one event
// reported twice without merging two events that merely sound alike, it never
// rewards repetition, it keeps every source, and it never calls an AI model.

const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  buildMasterNews,
  canonicalUrl,
  parseWeights,
  normalizeWeights,
  DEFAULT_WEIGHTS,
  RANKING_VERSION,
  MasterNewsStore,
  MasterNewsService,
  vancouverDateKey,
  sameEvent,
  normalizeCandidate,
  buildCandidates,
} = require("../src/services/master-news");
const { generations, AT } = require("./fixtures/master-news-desks");

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "md-master-news-"));
}

function desk(section, content, { generatedAt = AT, sources = [], promptId = `${section}/test` } = {}) {
  return { section, generatedAt, cycleId: null, model: "fixture", promptId, content, sources };
}

function candidatesFrom(...gens) {
  return buildCandidates(gens).candidates.map(normalizeCandidate);
}

test("the fixture ranks the 50bp Fed cut first and explains why", () => {
  const snapshot = buildMasterNews(generations);
  const headlines = snapshot.stories.map((story) => story.headline);
  assert.deepStrictEqual(headlines.slice(0, 4), [
    "Federal Reserve cuts rates by 50bp in surprise move",
    "Missile strikes hit tanker in Strait of Hormuz; Brent jumps 6%",
    "Bitcoin climbs 4% after Fed cut as spot bitcoin ETF inflows hit $1.2 billion",
    "ECB holds rates at 2.00%",
  ]);
  const fed = snapshot.stories[0];
  assert.strictEqual(fed.rank, 1);
  assert.ok(fed.importance > snapshot.stories[1].importance);
  // Every factor and weight is on the record.
  assert.deepStrictEqual(Object.keys(fed.factors).sort(), Object.keys(DEFAULT_WEIGHTS).sort());
  assert.match(fed.rationale, /market impact .*×0\.3/);
  assert.match(fed.whyItMatters, /Desk view:/);
  // Assets come from the story's own words, each with its evidence.
  for (const asset of ["SPY", "QQQ", "US10Y", "DXY", "GOLD"]) {
    const found = fed.assets.find((entry) => entry.asset === asset);
    assert.ok(found, `${asset} should be detected`);
    assert.ok(found.evidence);
  }
  // Reported vs. suggested: the S&P move is reported; gold is only the
  // desk's view of a possible effect.
  assert.strictEqual(fed.assets.find((entry) => entry.asset === "SPY").basis, "reported");
  assert.strictEqual(fed.assets.find((entry) => entry.asset === "GOLD").basis, "desk-view");
  assert.ok(fed.interpretation.some((line) => /could lift equities/.test(line)));
  assert.ok(fed.reportedFacts.some((line) => /lowered the target range/.test(line)));
  // Low-impact local news ranks last, however fresh it is.
  assert.strictEqual(snapshot.stories.at(-1).headline, "Town council in Ghent approves new cycling lanes");
});

test("one event on two desks merges, keeping both desks' wording and every source", () => {
  const snapshot = buildMasterNews(generations);
  const fed = snapshot.stories[0];
  assert.deepStrictEqual(fed.sections, ["economics", "markets"]);
  assert.strictEqual(fed.variants.length, 2);
  assert.ok(fed.variants.some((variant) => variant.headline === "Fed cuts 50bp; S&P 500 and Nasdaq rally"));
  assert.strictEqual(fed.mergeReasons[0].reason, "shared-canonical-url");
  // www/no-www and a #fragment are the same canonical source, recorded once
  // with both desks that cited it.
  const fedSources = fed.sources.filter((source) => /federalreserve\.gov/.test(source.canonicalUrl));
  assert.strictEqual(fedSources.length, 1);
  assert.deepStrictEqual(fedSources[0].reportedBy.sort(), ["economics", "markets"]);
  assert.strictEqual(snapshot.counts.candidates, 8);
  assert.strictEqual(snapshot.counts.duplicatesMerged, 1);
  assert.strictEqual(snapshot.counts.uniqueStories, 7);
});

test("similar headlines about different events stay separate", () => {
  const [fed, ecb] = candidatesFrom(
    desk("economics", "**#1 UNITED STATES — Fed holds rates steady at 4.25%**\n- The Federal Reserve kept rates unchanged."),
    desk("markets", "**#1 EUROZONE — ECB holds rates steady at 2.00%**\n- The ECB kept rates unchanged."),
  );
  assert.strictEqual(sameEvent(fed, ecb).same, false);
  assert.strictEqual(sameEvent(fed, ecb).reason, "different-actors");

  const [apple, msft] = candidatesFrom(
    desk("markets", "**#1 Apple beats earnings estimates as iPhone sales rise**\n- Apple reported revenue of $95 billion."),
    desk("economics", "**#1 Microsoft beats earnings estimates as cloud sales rise**\n- Microsoft reported revenue of $70 billion."),
  );
  assert.strictEqual(sameEvent(apple, msft).same, false);

  const [cut25, cut50] = candidatesFrom(
    desk("economics", "**#1 UNITED STATES — Fed cuts rates by 25bp**\n- The Federal Reserve lowered rates."),
    desk("markets", "**#1 UNITED STATES — Fed cuts rates by 50bp**\n- The Federal Reserve lowered rates."),
  );
  assert.strictEqual(sameEvent(cut25, cut50).reason, "different-figures");

  const [usCpi, ukCpi] = candidatesFrom(
    desk("economics", "**#1 UNITED STATES — CPI inflation rises to 3.1% in September**\n- Prices rose."),
    desk("markets", "**#1 UNITED KINGDOM — CPI inflation rises to 3.1% in September**\n- Prices rose."),
  );
  assert.strictEqual(sameEvent(usCpi, ukCpi).same, false);
});

test("the same event worded differently by two desks merges without a shared URL", () => {
  const snapshot = buildMasterNews([
    desk("geopolitics", "**#1 EUROPE — EU approves new Russia sanctions package targeting oil exports**\n- The European Union adopted its 20th package against Russia."),
    desk("economics", "**#1 EU — European Union adopts Russia sanctions package on oil exports**\n- EU ministers approved the package against Russia."),
  ]);
  assert.strictEqual(snapshot.counts.uniqueStories, 1);
  assert.strictEqual(snapshot.stories[0].mergeReasons[0].reason, "same-actors-same-description");
});

test("repetition does not raise importance", () => {
  const story = "**#1 UNITED STATES — Federal Reserve cuts rates by 50bp**\n- FOMC lowered rates ([reuters.com](https://www.reuters.com/fed-cut)).";
  const single = buildMasterNews([desk("economics", story, { sources: [{ url: "https://www.reuters.com/fed-cut" }] })]);
  const repeated = buildMasterNews([
    desk("economics", story, { sources: [{ url: "https://www.reuters.com/fed-cut" }] }),
    desk("markets", story.replace("reuters.com/fed-cut", "reuters.com/fed-cut?utm_source=x"), {
      sources: [
        { url: "https://www.reuters.com/fed-cut?utm_source=x" },
        { url: "https://www.cnbc.com/fed-cut-copy" },
        { url: "https://finance.yahoo.com/fed-cut-copy" },
      ],
    }),
  ]);
  assert.strictEqual(repeated.counts.uniqueStories, 1);
  assert.strictEqual(repeated.stories[0].score, single.stories[0].score);
});

test("ranking is deterministic and independent of input order", () => {
  const a = buildMasterNews(generations);
  const b = buildMasterNews([...generations].reverse());
  assert.strictEqual(a.id, b.id);
  assert.deepStrictEqual(a.top10, b.top10);
  assert.deepStrictEqual(a.stories, b.stories);
  assert.ok(a.id.startsWith("mns_"));
  assert.strictEqual(a.rankingVersion, RANKING_VERSION);
  assert.strictEqual(a.aiCalls, 0);
});

test("Top 5 is the first five of the same Top 10", () => {
  const many = desk("economics", Array.from({ length: 12 }, (_, index) =>
    `**#${index + 1} REGION${index} — Distinct headline number ${index} about Topic${index}**\n- Fact ${index}.`).join("\n\n"));
  const snapshot = buildMasterNews([many]);
  assert.strictEqual(snapshot.top10.length, 10);
  assert.deepStrictEqual(snapshot.top5, snapshot.top10.slice(0, 5));
  assert.deepStrictEqual(snapshot.stories.map((story) => story.id), snapshot.top10);
});

test("empty and partially populated desks", () => {
  const empty = buildMasterNews([]);
  assert.deepStrictEqual(empty.stories, []);
  assert.strictEqual(empty.counts.desksUsed, 0);
  assert.strictEqual(empty.asOf, null);

  const partial = buildMasterNews([generations[1]]);
  assert.strictEqual(partial.counts.desksUsed, 1);
  assert.ok(partial.stories.length > 0);
  assert.ok(partial.stories.every((story) => story.category === "economics"));
});

test("missing sources get the reliability floor and say so; unplaced citations stay on the desk", () => {
  const snapshot = buildMasterNews([
    desk("crypto", "**#1 GLOBAL — Small exchange halts withdrawals**\n- No link given.", {
      sources: [{ url: "https://example.org/unrelated" }],
    }),
  ]);
  const story = snapshot.stories[0];
  assert.deepStrictEqual(story.sources, []);
  assert.strictEqual(story.factors.sourceReliability, 0.2);
  assert.match(story.whyItMatters, /No source citation/);
  assert.strictEqual(snapshot.desks[0].unattributedSources[0].canonicalUrl, "https://example.org/unrelated");
  assert.strictEqual(snapshot.counts.sources, 1);
});

test("citation annotations attach a source to the story they point into", () => {
  const content = "**#1 A — First story about Alpha**\n- Detail.\n\n**#2 B — Second story about Beta**\n- Detail.";
  const at = content.indexOf("Second");
  const snapshot = buildMasterNews([
    desk("economics", content, { sources: [{ url: "https://www.reuters.com/beta", startIndex: at, endIndex: at + 5 }] }),
  ]);
  const beta = snapshot.stories.find((story) => /Beta/.test(story.headline));
  const alpha = snapshot.stories.find((story) => /Alpha/.test(story.headline));
  assert.strictEqual(beta.sources.length, 1);
  assert.strictEqual(alpha.sources.length, 0);
});

test("canonical URLs drop tracking, fragments, www and trailing slashes", () => {
  assert.strictEqual(
    canonicalUrl("https://WWW.Reuters.com/world/story/?utm_source=openai&id=7#top"),
    "https://reuters.com/world/story?id=7",
  );
  assert.strictEqual(canonicalUrl("http://reuters.com/world/story"), "https://reuters.com/world/story");
  assert.strictEqual(canonicalUrl("javascript:alert(1)"), null);
  assert.strictEqual(canonicalUrl("not a url"), null);
});

test("token lists written before the Crypto desk became news are not ranked", () => {
  const legacy = { ...generations[3], promptId: undefined };
  const snapshot = buildMasterNews([legacy]);
  assert.strictEqual(snapshot.counts.desksUsed, 0);
});

test("a desk more than 48 hours older than the newest desk is left out", () => {
  const stale = { ...generations[0], generatedAt: "2026-10-16T00:00:00.000Z" };
  const snapshot = buildMasterNews([stale, generations[1]]);
  assert.deepStrictEqual(snapshot.staleInputs.map((entry) => entry.section), ["geopolitics"]);
  assert.ok(snapshot.stories.every((story) => story.category !== "geopolitics"));
});

test("weights are configurable, renormalized, and change the snapshot id", () => {
  assert.deepStrictEqual(parseWeights(""), DEFAULT_WEIGHTS);
  assert.deepStrictEqual(parseWeights("{not json"), DEFAULT_WEIGHTS);
  const custom = normalizeWeights({ marketImpact: 2, eventMagnitude: 1, crossMarketBreadth: 1, freshness: 0, sourceReliability: 0 });
  assert.strictEqual(custom.marketImpact, 0.5);
  const sum = Object.values(custom).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sum - 1) < 1e-6);
  const a = buildMasterNews(generations);
  const b = buildMasterNews(generations, { weights: custom });
  assert.notStrictEqual(a.id, b.id);
  assert.deepStrictEqual(b.weights, custom);
});

test("reporting day uses America/Vancouver boundaries", () => {
  // 05:00 UTC on the 20th is still the evening of the 19th in Vancouver (PDT).
  assert.strictEqual(vancouverDateKey("2026-10-20T05:00:00.000Z"), "2026-10-19");
  assert.strictEqual(vancouverDateKey("2026-10-20T08:00:00.000Z"), "2026-10-20");
  // A December instant that is still the 30th whether the zone data has
  // British Columbia on UTC-8 in winter or on permanent UTC-7.
  assert.strictEqual(vancouverDateKey("2026-12-01T06:59:00.000Z"), "2026-11-30");
  const snapshot = buildMasterNews([desk("economics", "**#1 A — Story about Alpha**", { generatedAt: "2026-10-20T05:00:00.000Z" })]);
  assert.strictEqual(snapshot.reportDate, "2026-10-19");
});

test("the store saves a ranking once and fails closed on an unreadable file", () => {
  const dataDir = tmpDir();
  const store = new MasterNewsStore({ dataDir, logger: { error() {} } });
  const snapshot = buildMasterNews(generations);
  const first = store.save(snapshot);
  const second = store.save(snapshot);
  assert.strictEqual(first.created, true);
  assert.strictEqual(second.created, false);
  assert.strictEqual(second.snapshot.generatedAt, first.snapshot.generatedAt);
  assert.strictEqual(store.latest().id, snapshot.id);
  assert.strictEqual(store.get(snapshot.id).stories.length, snapshot.stories.length);
  assert.strictEqual(store.list().length, 1);
  assert.strictEqual(store.list()[0].stories, undefined);

  fs.writeFileSync(path.join(dataDir, "master-news-snapshots.json"), "{broken");
  assert.throws(() => store.latest());
});

test("the service rebuilds only when desk inputs change, and never calls a model", () => {
  const dataDir = tmpDir();
  let log = [generations[1]];
  const reporterService = {
    listGenerations: () => log,
    _client: { responses: { create() { throw new Error("Master News must not call the model"); } } },
  };
  const service = new MasterNewsService({ reporterService, store: new MasterNewsStore({ dataDir }), logger: { error() {} } });
  const a = service.current();
  const again = service.current();
  assert.strictEqual(a.id, again.id);
  assert.strictEqual(again.generatedAt, a.generatedAt);

  log = generations;
  const b = service.current();
  assert.notStrictEqual(b.id, a.id);
  assert.strictEqual(service.list().length, 2);
  assert.strictEqual(service.get(a.id).id, a.id);
});

test("source links are http(s) only and safe to place in an href", () => {
  const snapshot = buildMasterNews([
    desk("economics", '**#1 A — Story about Alpha**\n- See [x](https://example.com/a"onmouseover="alert(1)) and [y](javascript:alert(1)).', {
      sources: [{ url: "javascript:alert(2)" }],
    }),
  ]);
  const urls = snapshot.stories[0].sources.map((source) => source.url);
  assert.ok(urls.every((url) => /^https?:\/\//.test(url)));
  assert.ok(urls.every((url) => !url.includes('"')));
  assert.deepStrictEqual(snapshot.desks[0].unattributedSources, []);
});

test("the desks' house format parses: emoji kickers, dotted labels and named sources", () => {
  const content = [
    "**The tape:** Risk-on after the Fed.",
    "",
    "**#1 🏦 US — Fed cuts rates by 50bp, Powell flags more easing**",
    "- What happened: The FOMC cut by 50bp to 3.75%.",
    "- Why it matters: Cheaper credit for borrowers.",
    "- Assets: SPY, DXY · Sentiment: 🟢 Bullish",
    "- Source: Reuters",
    "",
    "**#2 🔓 DeFi — Lending protocol drained of $40 million**",
    "- 🔥 Why now: Exploit hit overnight.",
    "- Next: audit report due Friday · Tone: 🔴 restrictive",
  ].join("\n");
  const snapshot = buildMasterNews([desk("crypto", content)]);
  assert.strictEqual(snapshot.counts.candidates, 2, "the opening line is not a story");
  const fed = snapshot.stories.find((story) => /Fed cuts/.test(story.headline));
  assert.strictEqual(fed.headline, "Fed cuts rates by 50bp, Powell flags more easing");
  assert.strictEqual(fed.region, "US");
  assert.deepStrictEqual(fed.reportedFacts, ["The FOMC cut by 50bp to 3.75%."]);
  assert.deepStrictEqual(fed.interpretation, ["Cheaper credit for borrowers."]);
  assert.deepStrictEqual(fed.sentiments, ["bullish"]);
  assert.deepStrictEqual(fed.namedSources, ["Reuters"]);
  assert.deepStrictEqual(fed.sources, [], "a named publication is not a citation");
  assert.strictEqual(fed.factors.sourceReliability, 0.5);
  assert.match(fed.whyItMatters, /Source named but not linked: Reuters\./);
  const defi = snapshot.stories.find((story) => /DeFi|drained/.test(story.headline));
  assert.strictEqual(defi.region, "DeFi");
  assert.deepStrictEqual(defi.sentiments, ["bearish"]);
  assert.strictEqual(defi.factors.sourceReliability, 0.2);
});
