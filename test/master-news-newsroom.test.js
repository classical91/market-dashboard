"use strict";

// Master News inside the newsroom: a cycle's generation feeds the stored
// snapshot, Run Now never broadcasts, two Run Now clicks never fan the desks
// out twice, page reads never generate, and the ShareClaw agent is never
// reported as connected on the strength of the dashboard answering.

const test = require("node:test");
const assert = require("node:assert");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const fs = require("node:fs");
const express = require("express");

const { createReporterRouter } = require("../src/routes/reporter");
const { createNewsroomRouter } = require("../src/routes/newsroom");
const { createRequireAdmin } = require("../src/middleware/admin-auth");
const { NewsroomService } = require("../src/services/newsroom");
const { NewsroomCycleStore } = require("../src/services/newsroom-cycles");
const { ReporterService } = require("../src/services/reporter");
const { PersistentReporterCache } = require("../src/services/persistent-cache");
const { BroadcastLedgerStore } = require("../src/services/broadcast-ledger");
const { MasterNewsService, MasterNewsStore } = require("../src/services/master-news");
const { generations } = require("./fixtures/master-news-desks");

const ADMIN_KEY = "test-admin-key";
const quiet = { error() {}, warn() {}, log() {} };

function fakeTelegram() {
  const calls = [];
  return {
    calls,
    configured: true,
    _chatIds: [{ chatId: "-100111", threadId: "1" }],
    async postReportSection({ newsType }) {
      calls.push(newsType);
      return { posted: 1, failed: 0, destinations: [{ channel: "telegram", chatId: "-100111", threadId: "1", status: "posted", messageId: "9" }] };
    },
  };
}

function build({ generateDelayMs = 0 } = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "md-master-newsroom-"));
  const reporterService = new ReporterService({
    cache: new PersistentReporterCache(path.join(dataDir, "reporter-cache.json")),
    apiKey: "test-key",
    model: "test-model",
    dataDir,
  });
  const fixtureBySection = Object.fromEntries(generations.map((entry) => [entry.section, entry]));
  const providerCalls = [];
  reporterService._generate = async (prompt) => {
    providerCalls.push(prompt);
    if (generateDelayMs) await new Promise((resolve) => setTimeout(resolve, generateDelayMs));
    const section = /GEOPOLITICAL/.test(prompt) ? "geopolitics" : /ECONOMIC DEVELOPMENTS/.test(prompt) ? "economics"
      : /CRYPTO NEWS/.test(prompt) ? "crypto" : "markets";
    const { content, sources } = fixtureBySection[section];
    return { content, sources, usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15, webSearchCalls: 1 } };
  };
  const masterNewsService = new MasterNewsService({ reporterService, store: new MasterNewsStore({ dataDir, logger: quiet }), logger: quiet });
  const telegramService = fakeTelegram();
  const cycleStore = new NewsroomCycleStore({ dataDir, logger: quiet });
  const broadcastLedgerStore = new BroadcastLedgerStore({ dataDir, logger: quiet });
  const newsroomService = new NewsroomService({
    cycleStore,
    reporterService,
    masterNewsService,
    telegramService,
    broadcastLedgerStore,
    logger: quiet,
  });
  return { dataDir, reporterService, masterNewsService, telegramService, cycleStore, broadcastLedgerStore, newsroomService, providerCalls };
}

async function withApp(ctx, run) {
  const requireAdmin = createRequireAdmin({ adminKey: ADMIN_KEY });
  const app = express();
  app.use(express.json());
  app.use("/api/daily-report", createReporterRouter({ ...ctx, requireAdmin }));
  app.use("/api/newsroom", createNewsroomRouter({ ...ctx, requireAdmin }));
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await run(base);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test("Run Now generates every desk, stores a ranked snapshot and broadcasts nothing", async () => {
  const ctx = build();
  const result = await ctx.newsroomService.runCycle({ trigger: "manual", deliver: false, cycleKey: "manual:a" });
  assert.strictEqual(result.cycle.status, "generated");
  assert.strictEqual(result.cycle.sectionsGenerated.length, 4);
  assert.deepStrictEqual(ctx.telegramService.calls, []);
  assert.deepStrictEqual(ctx.broadcastLedgerStore.list({ limit: 10 }), []);

  const snapshot = ctx.masterNewsService.current();
  assert.strictEqual(snapshot.counts.desksUsed, 4);
  assert.strictEqual(snapshot.stories[0].headline, "Federal Reserve cuts rates by 50bp in surprise move");
  // The snapshot is traceable to the cycle that produced its inputs.
  assert.ok(snapshot.inputs.every((input) => input.cycleId === result.cycle.id));
});

test("concurrent Run Now requests fan the desks out once", async () => {
  const ctx = build({ generateDelayMs: 30 });
  const [first, second] = await Promise.all([
    ctx.newsroomService.runCycle({ trigger: "manual", deliver: false, cycleKey: "manual:one" }),
    new Promise((resolve) => setTimeout(resolve, 5)).then(() =>
      ctx.newsroomService.runCycle({ trigger: "manual", deliver: false, cycleKey: "manual:two" })),
  ]);
  assert.strictEqual(first.cycle.status, "generated");
  assert.strictEqual(second.skipped, "another-cycle-running");
  assert.strictEqual(second.cycle.id, first.cycle.id);
  assert.strictEqual(ctx.providerCalls.length, 4);
  assert.strictEqual(ctx.cycleStore.list({ limit: 10 }).length, 1);
});

test("duplicate scheduled invocations share one cycle and one generation", async () => {
  const ctx = build({ generateDelayMs: 20 });
  const scheduledAt = "2026-10-19T13:00:00.000Z";
  const [a, b] = await Promise.all([
    ctx.newsroomService.runCycle({ scheduledAt, trigger: "cron", deliver: false }),
    ctx.newsroomService.runCycle({ scheduledAt, trigger: "cron", deliver: false }),
  ]);
  assert.strictEqual(a.cycle.id, b.cycle.id);
  assert.ok([a.skipped, b.skipped].includes("already-running"));
  assert.strictEqual(ctx.providerCalls.length, 4);
});

test("a budget refusal fails the cycle as non-retryable without spending", async () => {
  const ctx = build();
  ctx.reporterService._dailyGenerationLimit = 2;
  const result = await ctx.newsroomService.runCycle({ trigger: "manual", deliver: false, cycleKey: "manual:budget" });
  assert.strictEqual(result.cycle.status, "generation_failed");
  assert.strictEqual(ctx.providerCalls.length, 2);
  assert.strictEqual(result.cycle.lastError.code, "budget_exceeded");
  assert.strictEqual(result.cycle.lastError.retryable, false);
  // What was generated is still ranked.
  assert.strictEqual(ctx.masterNewsService.current().counts.desksUsed, 2);
});

test("health reports the agent route as unverified and carries usage and ranking counts only", async () => {
  const ctx = build();
  await ctx.newsroomService.runCycle({ trigger: "manual", deliver: false, cycleKey: "manual:h" });
  const health = ctx.newsroomService.health();
  assert.strictEqual(health.agentRoute.verified, false);
  assert.strictEqual(health.agentRoute.status, "warn");
  assert.strictEqual(health.usage.generations, 4);
  assert.strictEqual(health.usage.webSearchCalls, 4);
  assert.strictEqual(health.masterNews.counts.desksUsed, 4);
  const body = JSON.stringify(health);
  assert.doesNotMatch(body, /Federal Reserve cuts rates/, "health must not carry report text");
});

test("page reads never generate; generation and broadcast require the admin key", async () => {
  const ctx = build();
  await withApp(ctx, async (base) => {
    const empty = await (await fetch(`${base}/api/daily-report/master`)).json();
    assert.deepStrictEqual(empty.stories, []);
    await fetch(`${base}/api/daily-report?ttlHours=24`);
    await fetch(`${base}/api/daily-report/usage`);
    await fetch(`${base}/api/newsroom/health`);
    assert.strictEqual(ctx.providerCalls.length, 0, "no provider call on page load");

    for (const route of ["/api/daily-report/generate?section=crypto", "/api/daily-report/broadcast", "/api/newsroom/cycles/run"]) {
      const res = await fetch(`${base}${route}`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      assert.strictEqual(res.status, 401, `${route} must require the admin key`);
    }
    assert.strictEqual(ctx.providerCalls.length, 0);

    const generated = await fetch(`${base}/api/daily-report/generate?section=economics`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-admin-key": ADMIN_KEY },
      body: "{}",
    });
    assert.strictEqual(generated.status, 200);
    assert.strictEqual(ctx.providerCalls.length, 1);
    assert.deepStrictEqual(ctx.telegramService.calls, [], "generation never broadcasts");

    const snapshot = await (await fetch(`${base}/api/daily-report/master`)).json();
    assert.strictEqual(snapshot.counts.desksUsed, 1);
    const byId = await fetch(`${base}/api/daily-report/master/${snapshot.id}`);
    assert.strictEqual((await byId.json()).id, snapshot.id);
    assert.strictEqual((await fetch(`${base}/api/daily-report/master/mns_missing`)).status, 404);
    const history = await (await fetch(`${base}/api/daily-report/master/history`)).json();
    assert.strictEqual(history.snapshots[0].id, snapshot.id);
    assert.strictEqual(ctx.providerCalls.length, 1, "reading Master News never generates");
  });
});

test("stored reports and the ranking stay readable when the provider is down", async () => {
  const ctx = build();
  await ctx.newsroomService.runCycle({ trigger: "manual", deliver: false, cycleKey: "manual:up" });
  ctx.reporterService._generate = async () => { throw Object.assign(new Error("upstream unavailable"), { status: 503 }); };
  const before = ctx.masterNewsService.current();
  // A fresh process over the same data directory, provider still down.
  const restarted = new ReporterService({
    cache: new PersistentReporterCache(path.join(ctx.dataDir, "reporter-cache-2.json")),
    apiKey: "test-key",
    dataDir: ctx.dataDir,
  });
  const report = restarted.peekReport();
  assert.ok(report.economics && report.crypto);
  const reread = new MasterNewsService({ reporterService: restarted, store: new MasterNewsStore({ dataDir: ctx.dataDir }) });
  assert.strictEqual(reread.current().id, before.id);
});
