"use strict";

// The four news desks, the Emerging Tokens list that used to be the Crypto
// desk, and the cost controls around paid generation.

const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  ReporterService,
  REPORT_SECTIONS,
  STORED_SECTIONS,
  PROMPT_IDS,
  promptForSection,
  extractUsage,
  extractSources,
  estimateCost,
  vancouverDateKey,
} = require("../src/services/reporter");
const { PersistentReporterCache } = require("../src/services/persistent-cache");
const { classifyFailure } = require("../src/services/failure-classification");

function fakeClient({ fail = null } = {}) {
  const calls = [];
  return {
    calls,
    responses: {
      async create(request) {
        calls.push(request);
        if (fail) throw fail;
        return {
          output_text: `**#1 GLOBAL — Story for ${calls.length}**\n- Fact.`,
          output: [
            { type: "web_search_call" },
            { type: "web_search_call" },
            {
              type: "message",
              content: [{ annotations: [{ type: "url_citation", url: "https://www.reuters.com/a", title: "A", start_index: 3, end_index: 9 }] }],
            },
          ],
          usage: { input_tokens: 1000, output_tokens: 500, total_tokens: 1500 },
        };
      },
    },
  };
}

function reporter(options = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "md-reporter-desks-"));
  const client = options.client || fakeClient();
  const service = new ReporterService({
    cache: new PersistentReporterCache(path.join(dataDir, "reporter-cache.json")),
    apiKey: "test-key",
    model: "test-model",
    dataDir,
    client,
    ...options,
  });
  return { service, client, dataDir };
}

test("each desk has its own brief, and Crypto is news rather than token discovery", () => {
  assert.deepStrictEqual(REPORT_SECTIONS, ["geopolitics", "economics", "markets", "crypto"]);
  assert.deepStrictEqual(STORED_SECTIONS, [...REPORT_SECTIONS, "tokens"]);
  assert.match(promptForSection("geopolitics", "D"), /GEOPOLITICAL DEVELOPMENTS/);
  assert.match(promptForSection("economics", "D"), /GLOBAL ECONOMIC DEVELOPMENTS/);
  assert.match(promptForSection("markets", "D"), /stock market news/i);
  assert.match(promptForSection("markets", "D"), /earnings/i);
  assert.match(promptForSection("crypto", "D"), /CRYPTO NEWS BRIEF/);
  assert.match(promptForSection("crypto", "D"), /This is news, not a list of trending tokens/);
  assert.doesNotMatch(promptForSection("crypto", "D"), /TRENDING CRYPTO TOKENS/);
  assert.match(promptForSection("tokens", "D"), /TRENDING CRYPTO TOKENS/);
  // Every built-in brief tells the model not to pad to ten.
  for (const section of ["markets", "crypto"]) {
    assert.match(promptForSection(section, "D"), /if fewer than 10 verifiable stories exist/);
  }
  assert.strictEqual(new Set(Object.values(PROMPT_IDS)).size, STORED_SECTIONS.length);
});

test("a generation records its prompt id, citations with positions, and measured usage", async () => {
  const { service } = reporter();
  await service.generateReport(24 * 3600e3, "crypto");
  const [entry] = service.listGenerations({ section: "crypto" });
  assert.strictEqual(entry.promptId, "crypto-news/v1");
  assert.deepStrictEqual(entry.sources, [{ url: "https://www.reuters.com/a", title: "A", startIndex: 3, endIndex: 9 }]);
  assert.deepStrictEqual(entry.usage, { inputTokens: 1000, outputTokens: 500, totalTokens: 1500, webSearchCalls: 2 });
  // No prices configured: usage is measured but no dollar figure is invented.
  assert.strictEqual(entry.estimatedCostUsd, null);
});

test("cost is estimated only from configured prices", () => {
  const usage = { inputTokens: 1_000_000, outputTokens: 500_000, webSearchCalls: 4 };
  assert.strictEqual(estimateCost(usage, null), null);
  assert.strictEqual(estimateCost(usage, { inputPerMTok: 0, outputPerMTok: 0 }), null);
  assert.strictEqual(estimateCost(usage, { inputPerMTok: 0.4, outputPerMTok: 1.6, webSearchPerCall: 0.01 }), 1.24);
  assert.strictEqual(estimateCost({ inputTokens: null, outputTokens: 5, webSearchCalls: 0 }, { inputPerMTok: 1, outputPerMTok: 1 }), null);
  assert.deepStrictEqual(extractUsage({}), { inputTokens: null, outputTokens: null, totalTokens: null, webSearchCalls: 0 });
  assert.deepStrictEqual(extractSources({ output: [] }), []);
});

test("usage is summed per America/Vancouver day", async () => {
  const pricing = { inputPerMTok: 1, outputPerMTok: 2, webSearchPerCall: 0 };
  const { service } = reporter({ pricing });
  await service.generateReport(24 * 3600e3, "economics");
  await service.generateReport(24 * 3600e3, "markets");
  const usage = service.usageSummary();
  assert.strictEqual(usage.timezone, "America/Vancouver");
  assert.strictEqual(usage.dateKey, vancouverDateKey());
  assert.strictEqual(usage.generations, 2);
  assert.strictEqual(usage.inputTokens, 2000);
  assert.strictEqual(usage.webSearchCalls, 4);
  assert.strictEqual(usage.estimatedCostUsd, 0.004);
  assert.strictEqual(usage.pricingConfigured, true);
});

test("the daily generation limit refuses before any paid call, and reuse is never blocked", async () => {
  const { service, client } = reporter({ dailyGenerationLimit: 1 });
  await service.generateReport(24 * 3600e3, "geopolitics");
  assert.strictEqual(client.calls.length, 1);

  const refused = await service.generateReport(24 * 3600e3, "economics");
  assert.strictEqual(refused.budgetExceeded, true);
  assert.match(refused.error, /Daily generation limit reached/);
  assert.strictEqual(client.calls.length, 1, "no provider call after the limit");
  // The saved desk is still served.
  assert.ok(refused.geopolitics);

  const reused = await service.generateReport(24 * 3600e3, "geopolitics");
  assert.strictEqual(reused.generationSkipped, true);
  assert.strictEqual(client.calls.length, 1);
});

test("a budget refusal is classified as not retryable", () => {
  const classified = classifyFailure(Object.assign(new Error("Daily budget reached"), { code: "budget_exceeded" }));
  assert.strictEqual(classified.code, "budget_exceeded");
  assert.strictEqual(classified.retryable, false);
});

test("429 holds the desk and keeps saved reports readable; timeouts surface for the newsroom to classify", async () => {
  const rateLimited = Object.assign(new Error("Rate limit exceeded"), { status: 429 });
  const { service, client } = reporter({ client: fakeClient({ fail: rateLimited }) });
  const first = await service.generateReport(24 * 3600e3, "markets");
  assert.strictEqual(first.rateLimited, true);
  const second = await service.generateReport(24 * 3600e3, "markets");
  assert.strictEqual(second.rateLimited, true);
  assert.strictEqual(client.calls.length, 1, "the cooldown does not retry immediately");
  assert.deepStrictEqual(service.listGenerations(), []);

  const timeout = Object.assign(new Error("Request timed out"), { name: "TimeoutError" });
  const { service: slow } = reporter({ client: fakeClient({ fail: timeout }) });
  await assert.rejects(() => slow.generateReport(24 * 3600e3, "markets"), /timed out/);
  assert.strictEqual(classifyFailure(timeout).retryable, true);
});

test("Emerging Tokens is stored separately and never re-arms the desk broadcast", async () => {
  const { service } = reporter();
  await service.generateReport(24 * 3600e3, "geopolitics");
  const before = service.peekReport().generatedAt;
  await new Promise((resolve) => setTimeout(resolve, 5));
  const report = await service.generateReport(24 * 3600e3, "tokens");
  assert.ok(report.tokens);
  assert.strictEqual(report.generatedAt, before);
  assert.ok(report.generatedAtBySection.tokens > before);
  assert.strictEqual(service.listGenerations({ section: "tokens" })[0].promptId, "tokens/v1");
  assert.deepStrictEqual(service.sections, REPORT_SECTIONS);
});

test("importing a historical log round-trips prompt ids", () => {
  const { service } = reporter();
  service.importLogEntries([
    { section: "crypto", generatedAt: "2026-10-01T10:00:00.000Z", content: "**#1 X — Y**", promptId: "crypto-news/v1" },
  ]);
  assert.strictEqual(service.listGenerations({ section: "crypto" })[0].promptId, "crypto-news/v1");
});

test("the tokens section falls back to the last pre-split token list", () => {
  const { service } = reporter();
  service.importLogEntries([
    { section: "crypto", generatedAt: "2026-10-01T10:00:00.000Z", content: "**#1 PEPE (PEPE) - Ethereum / Meme**" },
  ]);
  const report = service.peekReport();
  assert.match(report.tokens, /PEPE/);
  // It still never re-arms the desk broadcast.
  assert.strictEqual(report.latestSection, "crypto");
});

test("a refusal retry records the usage of both paid attempts", async () => {
  let n = 0;
  const client = {
    responses: {
      async create() {
        n += 1;
        if (n === 1) return { output_text: "I'm sorry, I can't do that.", output: [], usage: { input_tokens: 100, output_tokens: 10, total_tokens: 110 } };
        return {
          output_text: "**#1 🌍 GLOBAL — Story**\n- What happened: Fact.",
          output: [{ type: "web_search_call" }],
          usage: { input_tokens: 200, output_tokens: 50, total_tokens: 250 },
        };
      },
    },
  };
  const { service } = reporter({ client });
  await service.generateReport(24 * 3600e3, "economics");
  const [entry] = service.listGenerations({ section: "economics" });
  assert.strictEqual(n, 2);
  assert.deepStrictEqual(entry.usage, { inputTokens: 300, outputTokens: 60, totalTokens: 360, webSearchCalls: 1 });
});

test("a Claude or Grok desk logs the usage its provider reported", async () => {
  const providers = {
    isConfigured: () => true,
    list: () => [{ id: "anthropic", configured: true }],
    defaultModel: () => "claude-test",
    async generate() {
      return { content: "**#1 🌍 GLOBAL — Story**\n- What happened: Fact.", sources: [], usage: { inputTokens: 9, outputTokens: 4, totalTokens: 13, webSearchCalls: 2 } };
    },
  };
  const aiSettings = {
    get: () => ({ default: { provider: "anthropic", model: "claude-test" }, desks: {} }),
    resolve: () => ({ provider: "anthropic", model: "claude-test", prompt: "" }),
  };
  const { service } = reporter({ providers, aiSettings, pricing: { inputPerMTok: 1, outputPerMTok: 1, webSearchPerCall: 0.01 } });
  await service.generateReport(24 * 3600e3, "geopolitics");
  const [entry] = service.listGenerations({ section: "geopolitics" });
  assert.strictEqual(entry.provider, "anthropic");
  assert.deepStrictEqual(entry.usage, { inputTokens: 9, outputTokens: 4, totalTokens: 13, webSearchCalls: 2 });
  assert.strictEqual(entry.estimatedCostUsd, 0.020013);
});
