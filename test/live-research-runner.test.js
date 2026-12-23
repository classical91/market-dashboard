"use strict";

const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  CandleLiveResearchRunner,
  DemoTradingService,
} = require("../src/services/trading/live-research-runner");
const { TradingLabService } = require("../src/services/trading/trading-lab");
const { getLiveResearchStrategy } = require("../src/services/trading/strategies");
const { makeTradingConfig } = require("../src/services/trading/config");

const QUIET = { log() {}, warn() {}, error() {} };
const TRADEABLE_STATE = {
  regime: "TREND_UP",
  dailyBias: "BULLISH",
  volumeRatio: 1.6,
  macdBullish: true,
  stochSignal: "OVERSOLD_CROSS",
};

class MemoryStateCache {
  constructor() { this.map = new Map(); }
  get(key) {
    const value = this.map.get(key);
    return value == null ? null : JSON.parse(JSON.stringify(value));
  }
  set(key, value) {
    this.map.set(key, JSON.parse(JSON.stringify(value)));
    return value;
  }
}

function tempLab() {
  const lab = new TradingLabService({
    dataDir: fs.mkdtempSync(path.join(os.tmpdir(), "live-research-")),
    config: makeTradingConfig({ takerFeeRate: 0, slippageRate: 0, fundingRate8h: 0 }),
  });
  lab.stateForInterval = async () => ({ ...TRADEABLE_STATE });
  return lab;
}

function candle(index, overrides = {}) {
  const openTime = Date.now() - (200 - index) * 3_600_000;
  const close = overrides.close ?? 100;
  return {
    openTime,
    closeTime: openTime + 3_600_000 - 1,
    open: overrides.open ?? close,
    high: overrides.high ?? close + 1,
    low: overrides.low ?? close - 1,
    close,
    volume: 1000,
    ...overrides,
  };
}

function candles(count = 130) {
  return Array.from({ length: count }, (_, index) => candle(index));
}

function definition(id, evaluate) {
  return { ...getLiveResearchStrategy(id), evaluate };
}

function signal(direction, price = 100, extra = {}) {
  return {
    signal: direction,
    strategy: "test",
    price,
    error: null,
    reasons: direction === "FLAT" ? ["No setup on this confirmed close"] : [`${direction} setup confirmed`],
    indicators: { atr: 2, atrRatio: 1, volumeRatio: 1.6, macdBullish: direction === "LONG", trend: direction === "SHORT" ? "DOWN" : "UP" },
    confidence: null,
    stopHint: null,
    targetHint: null,
    ...extra,
  };
}

function runner({ id = "mindset_v1", evaluate, source, cache, lab } = {}) {
  return new CandleLiveResearchRunner({
    definition: definition(id, evaluate || (() => signal("FLAT"))),
    tradingLabService: lab || tempLab(),
    candleSource: source || { async getCandles() { return candles(); } },
    stateCache: cache || new MemoryStateCache(),
    symbol: "BTCUSDT",
    timeframe: "1h",
    logger: QUIET,
  });
}

// A live demo experiment begins with a BASELINE: the first cycle records the
// latest already-closed candle without evaluating it, because that candle
// closed before the experiment existed. Tests that want an entry therefore
// establish the baseline first and then deliver a genuinely new close.
async function startExperiment(subject) {
  const result = await subject.runOnce();
  assert.equal(result.status, "baseline", "the first cycle must be a baseline, not a trade");
  return result;
}

test("only a fully closed candle can produce live-research execution", async () => {
  const lab = tempLab();
  const future = candle(250, { openTime: Date.now(), closeTime: Date.now() + 3_600_000, close: 100 });
  const subject = runner({
    lab,
    source: { async getCandles() { return [future]; } },
    evaluate: () => signal("LONG"),
  });

  const result = await subject.runOnce();
  assert.equal(result.status, "waiting");
  assert.equal(lab.strategyLedger("mindset_v1").getOpenPositions().length, 0);
  assert.equal(subject.status().lastProcessedCandle, null);
});

test("a newly closed candle is evaluated once and persists structured intent", async () => {
  const lab = tempLab();
  const cache = new MemoryStateCache();
  const rows = candles();
  let evaluations = 0;
  const subject = runner({
    lab,
    cache,
    source: { async getCandles() { return rows; } },
    evaluate: () => { evaluations += 1; return signal("LONG"); },
  });

  await startExperiment(subject);
  assert.equal(evaluations, 0, "the baseline candle must never be evaluated for entry");
  rows.push(candle(131, { close: 100 }));
  await subject.runOnce();
  await subject.runOnce();

  const status = subject.status();
  assert.equal(evaluations, 1, "the same closed candle was evaluated twice");
  assert.equal(lab.strategyLedger("mindset_v1").getOpenPositions().length, 1);
  assert.equal(status.currentSignal, "LONG");
  assert.equal(status.currentIntent.code, "POSITION_OPENED");
  assert.equal(status.decisionTrail.at(-1).status, "OPENED");
  assert.ok(status.lastProcessedCandle.closeTime > 0);
  assert.ok(status.activity.some((entry) => entry.type === "position-opened"));
});

test("startup catch-up yields to I/O and bounds shared-cache writes", async () => {
  const cache = new MemoryStateCache();
  let writes = 0;
  const save = cache.set.bind(cache);
  cache.set = (...args) => { writes += 1; return save(...args); };
  const start = Date.now() - 300 * 60_000;
  const allRows = Array.from({ length: 200 }, (_, index) => candle(index, {
    openTime: start + index * 60_000,
    closeTime: start + (index + 1) * 60_000 - 1,
  }));
  let rows = allRows.slice(0, 100);
  let evaluations = 0;
  const subject = runner({
    cache,
    source: { async getCandles() { return rows; } },
    evaluate: () => { evaluations += 1; return signal("FLAT"); },
  });
  await startExperiment(subject);
  writes = 0;
  rows = allRows;
  let finished = false;
  const replay = subject.runOnce().then((result) => { finished = true; return result; });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(finished, false, "I/O must get a turn before the backlog finishes");
  const result = await replay;
  assert.equal(result.status, "processed");
  assert.equal(result.state.counters.candlesProcessed, 100);
  assert.equal(evaluations, 1, "only the newest close may evaluate entries");
  assert.ok(writes <= 2, `replayed 100 candles with ${writes} shared-cache rewrites`);
  assert.equal(subject.status().lastProcessedCandle.closeTime, allRows.at(-1).closeTime);
  await subject.runOnce();
  assert.equal(evaluations, 1, "persisted progress prevents replaying entries");
});

test("restart state prevents duplicate evaluation and duplicate execution", async () => {
  const lab = tempLab();
  const cache = new MemoryStateCache();
  const rows = candles();
  const source = { async getCandles() { return rows; } };
  let evaluations = 0;
  const evaluate = () => { evaluations += 1; return signal("LONG"); };

  await startExperiment(runner({ lab, cache, source, evaluate }));
  rows.push(candle(131, { close: 100 }));
  // A restart reads the persisted baseline and processes the new close once;
  // a second restart must not re-execute a candle already processed.
  await runner({ lab, cache, source, evaluate }).runOnce();
  await runner({ lab, cache, source, evaluate }).runOnce();

  assert.equal(evaluations, 1);
  assert.equal(lab.strategyLedger("mindset_v1").getOpenPositions().length, 1);
});

test("backtest-status strategies may collect live research without gaining scanner permission", async () => {
  const lab = tempLab();
  const rows = candles();
  const subject = runner({
    id: "donchian_breakout_v1", lab,
    source: { async getCandles() { return rows; } },
    evaluate: () => signal("LONG"),
  });

  await startExperiment(subject);
  rows.push(candle(131, { close: 100 }));
  const result = await subject.runOnce();
  assert.equal(result.status, "processed");
  assert.equal(lab.strategyLedger("donchian_breakout_v1").getOpenPositions().length, 1);
  await assert.rejects(
    () => lab.execute({
      strategyId: "donchian_breakout_v1",
      symbol: "BTCUSDT",
      direction: "LONG",
      entryPrice: 100,
      atr: 2,
      state: TRADEABLE_STATE,
    }),
    /cannot forward-paper trade/,
  );
});

test("each runner reads risk and writes trades only in its own account", async () => {
  const lab = tempLab();
  const rows = candles();
  const source = { async getCandles() { return rows; } };
  const mindset = runner({ id: "mindset_v1", lab, source, evaluate: () => signal("LONG") });
  const smc = runner({ id: "smc_v1", lab, source, evaluate: () => signal("LONG") });

  await Promise.all([startExperiment(mindset), startExperiment(smc)]);
  rows.push(candle(131, { close: 100 }));
  await Promise.all([mindset.runOnce(), smc.runOnce()]);

  assert.equal(lab.strategyLedger("mindset_v1").getOpenPositions().length, 1);
  assert.equal(lab.strategyLedger("smc_v1").getOpenPositions().length, 1);
  assert.equal(lab.strategyLedger("vwap_reversion_v1").getOpenPositions().length, 0);
  assert.equal(lab.book("main").getOpenPositions().length, 0);
});

test("a later candle continues SL/TP management before evaluating the next setup", async () => {
  const lab = tempLab();
  const cache = new MemoryStateCache();
  const rows = candles();
  let current = rows;
  const firstCloseTime = rows.at(-1).closeTime;
  // The bar immediately after the baseline — the first this experiment may act
  // on. Built once and its close time read from it: candle() derives timestamps
  // from Date.now(), so calling it twice produces two different bars.
  const entryBar = candle(130, { open: 100, high: 101, low: 99, close: 100 });
  const entryCloseTime = entryBar.closeTime;
  const subject = runner({
    lab,
    cache,
    source: { async getCandles() { return current; } },
    // LONG on the first close after the baseline, FLAT on every later one.
    evaluate: (_bars, index) => closeTimeAt(_bars[index]) === entryCloseTime
      ? signal("LONG")
      : signal("FLAT", 90, { indicators: { atr: 2, trend: "FLAT" } }),
  });

  await startExperiment(subject);
  // The entry candle has to close AFTER the baseline, so it is appended rather
  // than being the baseline itself.
  current = [...rows, entryBar];
  await subject.runOnce();
  assert.equal(lab.strategyLedger("mindset_v1").getOpenPositions().length, 1, "entry taken on the new close");
  current = [...current, candle(131, { open: 100, high: 101, low: 90, close: 90 })];
  await subject.runOnce();

  assert.equal(lab.strategyLedger("mindset_v1").getOpenPositions().length, 0);
  assert.equal(lab.strategyLedger("mindset_v1").getHistory().length, 1);
  assert.ok(subject.status().activity.some((entry) => entry.message.includes("STOP_HIT")));
});

test("downtime catch-up manages missed bars but evaluates and enters only the newest close", async () => {
  const lab = tempLab();
  const cache = new MemoryStateCache();
  let current = candles();
  let live = false;
  const evaluated = [];
  const subject = runner({
    lab,
    cache,
    source: { async getCandles(_symbol, _timeframe, options) {
      assert.equal(options.force, true, "runner must bypass cached unfinished klines");
      return current;
    } },
    evaluate: (bars, index) => {
      evaluated.push(closeTimeAt(bars[index]));
      return live ? signal("LONG") : signal("FLAT");
    },
  });

  await subject.runOnce();
  evaluated.length = 0;
  live = true;
  const missedOne = candle(131, { close: 101 });
  const missedTwo = candle(132, { close: 102 });
  const newest = candle(133, { close: 103 });
  current = [...current, missedOne, missedTwo, newest];

  await subject.runOnce();

  assert.deepEqual(evaluated, [newest.closeTime], "missed bars must not be scored with present-time context");
  const [position] = lab.strategyLedger("mindset_v1").getOpenPositions();
  assert.ok(position);
  assert.equal(position.openedAt, new Date(newest.closeTime).toISOString());
  assert.equal(position.executionOwner, "live-research");
  assert.equal(subject.status().activity.filter((entry) => entry.type === "catch-up").length, 2);
});

test("an opposing strategy signal does not add a live-only exit absent from backtesting", async () => {
  const lab = tempLab();
  const cache = new MemoryStateCache();
  let current = candles();
  let direction = "LONG";
  const subject = runner({
    lab,
    cache,
    source: { async getCandles() { return current; } },
    evaluate: () => signal(direction),
  });

  await startExperiment(subject);
  current = [...current, candle(131, { open: 100, high: 101, low: 99, close: 100 })];
  await subject.runOnce();
  const first = lab.strategyLedger("mindset_v1").getOpenPositions()[0];
  assert.ok(first, "a position must exist before an opposing signal can be tested");
  direction = "SHORT";
  current = [...current, candle(132, { open: 100, high: 101, low: 99, close: 100 })];
  await subject.runOnce();

  const [stillOpen] = lab.strategyLedger("mindset_v1").getOpenPositions();
  assert.equal(stillOpen.id, first.id);
  assert.equal(lab.strategyLedger("mindset_v1").getHistory().length, 0);
  assert.ok(!subject.status().activity.some((entry) => entry.message.includes("STRATEGY_EXIT")));
});

test("one runner error does not stop another account", async () => {
  const lab = tempLab();
  // One frozen candle set shared by every runner. Each call to candles()
  // derives timestamps from Date.now(), so regenerating per cycle made the
  // second cycle's "is there a new close?" answer depend on millisecond drift
  // between the two runOnce() calls — a flake, not a test.
  const rows = candles();
  const source = { async getCandles() { return rows; } };
  const service = new DemoTradingService({
    tradingLabService: lab,
    candleSource: source,
    stateCache: new MemoryStateCache(),
    // One market, so the two injected runners are the whole subsystem.
    symbols: ["BTCUSDT"],
    logger: QUIET,
  });
  service._runners.set("smc_v1|BTCUSDT|1h", runner({
    id: "smc_v1",
    lab,
    source,
    evaluate: () => { throw new Error("SMC test failure"); },
  }));
  service._runners.set("mindset_v1|BTCUSDT|1h", runner({ id: "mindset_v1", lab, source, evaluate: () => signal("FLAT") }));

  // First cycle baselines both accounts; a genuinely new close then arrives,
  // and the second cycle evaluates it.
  await service.runOnce();
  rows.push(candle(130, { close: 100 }));
  const cycle = await service.runOnce();
  assert.equal(cycle.status, "complete");
  assert.equal(service.statusFor("smc_v1").healthStatus, "ERROR");
  assert.equal(service.statusFor("mindset_v1").healthStatus, "RUNNING");
  assert.ok(service.statusFor("mindset_v1").lastSuccessfulEvaluationAt);
});

test("disabled live research reports an explicit paused state", () => {
  const service = new DemoTradingService({
    tradingLabService: tempLab(),
    candleSource: { async getCandles() { throw new Error("must not be called"); } },
    stateCache: new MemoryStateCache(),
    enabled: false,
    logger: QUIET,
  });
  const status = service.statusFor("donchian_breakout_v1");
  assert.equal(status.enabled, false);
  assert.equal(status.healthStatus, "PAUSED");
  assert.equal(status.runnerStatus, "PAUSED");
  assert.equal(status.currentIntent.code, "LIVE_RESEARCH_PAUSED");
  assert.match(status.currentIntent.reason, /LIVE_RESEARCH_ENABLED=false/);
});

test("Demo Trading keeps the strategy ledger when the Live Scanner also claims it", () => {
  // "One ledger, one writer" still holds; what changed is WHICH writer wins.
  //
  // Excluding the contested strategy was the fix for a boot crash, but it had a
  // consequence nobody wanted: mindset_v1 is the scanner's strategy, so it was
  // the one account with no demo runner — the strategy treated as most mature
  // was the only one not trading its own demo account. Every candle strategy is
  // now a first-class demo trader, so Demo Trading takes the ledger and the
  // contest is logged rather than silently resolved against it.
  //
  // Still never a throw: the constructor runs inside createApp(), and taking
  // the whole dashboard down to settle a writer conflict is what caused the
  // restart loop this rule was rewritten to escape.
  const service = new DemoTradingService({
    tradingLabService: tempLab(),
    candleSource: { async getCandles() { return candles(); } },
    stateCache: new MemoryStateCache(),
    enabled: true,
    reservedStrategyIds: ["mindset_v1"],
    logger: QUIET,
  });

  assert.equal(service.ownsStrategy("mindset_v1"), true, "Demo Trading owns every candle strategy's ledger");
  assert.deepEqual(service.contestedByScanner, ["mindset_v1"], "the conflict is reported, not hidden");
});

test("BananaGun is event-data-only and never receives a candle runner", () => {
  const service = new DemoTradingService({
    tradingLabService: tempLab(),
    candleSource: { async getCandles() { throw new Error("must not be called"); } },
    stateCache: new MemoryStateCache(),
    logger: QUIET,
  });
  const status = service.statusFor("shadow_bananagun_v1");
  assert.equal(service.runnersFor("shadow_bananagun_v1").length, 0);
  assert.equal(status.healthStatus, "EVENT_REPLAY_ONLY");
  assert.equal(status.runnerStatus, "WAITING_FOR_LIVE_EVENT_DATA");
  assert.match(status.currentIntent.reason, /candidate.*safety/i);
});

function closeTimeAt(row) {
  return Number(row && row.closeTime) || 0;
}

/* ── Experiment integrity ─────────────────────────────────── */

test("first startup establishes a baseline and cannot open a position", async () => {
  const lab = tempLab();
  const cache = new MemoryStateCache();
  let evaluated = 0;
  const subject = runner({
    lab,
    cache,
    // A signal that would trade every single candle, so nothing but the
    // baseline rule can be what keeps the ledger empty.
    evaluate: () => { evaluated += 1; return signal("LONG"); },
  });

  const result = await subject.runOnce();
  const status = subject.status();

  assert.equal(result.status, "baseline");
  assert.equal(evaluated, 0, "the baseline candle must not be evaluated for entry");
  assert.equal(lab.strategyLedger("mindset_v1").getOpenPositions().length, 0);
  assert.equal(lab.strategyLedger("mindset_v1").getHistory().length, 0);

  // The baseline is recorded, so the next cycle knows where the experiment began.
  assert.ok(status.lastProcessedCandle.closeTime > 0);
  assert.ok(status.baselineCandle.closeTime > 0);
  assert.equal(status.baselineCandle.closeTime, status.lastProcessedCandle.closeTime);
  assert.ok(status.baselineAt);
  assert.equal(status.runnerStatus, "WAITING_FOR_NEXT_CANDLE");
  assert.equal(status.currentIntent.code, "BASELINE_ESTABLISHED");
  assert.ok(status.activity.some((entry) => entry.type === "baseline"));
});

test("the first candle to close after the baseline can produce an entry", async () => {
  const lab = tempLab();
  const cache = new MemoryStateCache();
  const rows = candles();
  const subject = runner({ lab, cache, source: { async getCandles() { return rows; } }, evaluate: () => signal("LONG") });

  await startExperiment(subject);
  assert.equal(lab.strategyLedger("mindset_v1").getOpenPositions().length, 0);

  const fresh = candle(130, { close: 100 });
  rows.push(fresh);
  await subject.runOnce();

  const [position] = lab.strategyLedger("mindset_v1").getOpenPositions();
  assert.ok(position, "a candle closing after the baseline is tradeable");
  assert.equal(position.executionOwner, "live-research");
  // Opened at the new candle's close, not at the baseline's.
  assert.equal(position.openedAt, new Date(fresh.closeTime).toISOString());
});

test("state loss with an open position manages it without inventing an entry", async () => {
  const lab = tempLab();
  const cache = new MemoryStateCache();
  const rows = candles();
  const source = { async getCandles() { return rows; } };
  const subject = runner({ lab, cache, source, evaluate: () => signal("LONG") });

  await startExperiment(subject);
  rows.push(candle(130, { close: 100 }));
  await subject.runOnce();
  const opened = lab.strategyLedger("mindset_v1").getOpenPositions();
  assert.equal(opened.length, 1);

  // Runner state is lost; the ledger still holds the live-research position.
  cache.map.clear();
  const recovered = runner({ lab, cache, source, evaluate: () => signal("LONG") });
  // A bar that takes out the stop, so recovery has real work to do.
  rows.push(candle(131, { open: 100, high: 101, low: 80, close: 80 }));
  const result = await recovered.runOnce();

  assert.equal(result.status, "baseline", "recovery re-baselines rather than replaying history");
  const ledger = lab.strategyLedger("mindset_v1");
  // The stop was honoured — the position was not orphaned.
  assert.equal(ledger.getOpenPositions().length, 0);
  assert.equal(ledger.getHistory().length, 1, "exactly the one pre-existing trade, closed");
  const status = recovered.status();
  assert.ok(status.activity.some((entry) => entry.type === "recovery"));
  assert.ok(status.baselineCandle.closeTime > 0);
});

test("a reset restarts the experiment so no old candle can be traded", async () => {
  const lab = tempLab();
  const cache = new MemoryStateCache();
  const rows = candles();
  const source = { async getCandles() { return rows; } };
  const subject = runner({ lab, cache, source, evaluate: () => signal("LONG") });

  await startExperiment(subject);
  rows.push(candle(130, { close: 100 }));
  await subject.runOnce();
  assert.equal(lab.strategyLedger("mindset_v1").getOpenPositions().length, 1);

  const service = new DemoTradingService({
    tradingLabService: lab,
    candleSource: source,
    stateCache: cache,
    logger: QUIET,
  });
  service._runners.set("mindset_v1", subject);
  lab.attachLiveResearchService(service);

  const reset = await lab.resetExperiment("mindset_v1");
  assert.equal(reset.runnerReset, true, "the runner restarts with the ledger");
  assert.equal(reset.account.balance, reset.account.startingBalance);
  assert.equal(lab.strategyLedger("mindset_v1").getOpenPositions().length, 0);
  assert.equal(lab.strategyLedger("mindset_v1").getHistory().length, 0);

  // The very next cycle must re-baseline, not trade the candle it already saw.
  const after = await subject.runOnce();
  assert.equal(after.status, "baseline");
  assert.equal(lab.strategyLedger("mindset_v1").getOpenPositions().length, 0);
});

test("reading an account never mutates it", async () => {
  const lab = tempLab();
  const cache = new MemoryStateCache();
  const rows = candles();
  const subject = runner({ lab, cache, source: { async getCandles() { return rows; } }, evaluate: () => signal("LONG") });

  await startExperiment(subject);
  rows.push(candle(130, { close: 100 }));
  await subject.runOnce();

  const ledger = lab.strategyLedger("mindset_v1");
  const before = JSON.stringify({
    positions: ledger.getOpenPositions(),
    history: ledger.getHistory(),
    account: ledger.getAccount(),
  });

  // What a dashboard refresh does: read the account, the detail, the status.
  await lab.strategyAccounts();
  await lab.strategyAccount("mindset_v1");
  subject.status();
  await lab.strategyAccounts();

  assert.equal(
    JSON.stringify({
      positions: ledger.getOpenPositions(),
      history: ledger.getHistory(),
      account: ledger.getAccount(),
    }),
    before,
    "a page load changed the experiment",
  );
});

/* ── Writer conflicts must not take the app down ──────────── */

test("a writer conflict is reported and resolved, never fatal", () => {
  // This threw once, and mindset_v1 is both scanner eligible and live-research
  // eligible — so every deployment with ENABLE_LIVE_SCANNER=true failed to
  // boot, health check included. A resolvable conflict in one subsystem must
  // not stop the whole dashboard from starting.
  const service = new DemoTradingService({
    tradingLabService: tempLab(),
    candleSource: { async getCandles() { return candles(); } },
    stateCache: new MemoryStateCache(),
    reservedStrategyIds: ["mindset_v1"],
    logger: QUIET,
  });

  assert.deepEqual(service.contestedByScanner, ["mindset_v1"]);
  // Every candle strategy — the contested one included — is a demo trader.
  for (const id of ["mindset_v1", "smc_v1", "donchian_breakout_v1", "vwap_reversion_v1"]) {
    assert.equal(service.ownsStrategy(id), true, id);
  }
  assert.deepEqual(service.status().contestedByScanner, ["mindset_v1"]);
});

test("a contested strategy still gets its own demo runners", async () => {
  const lab = tempLab();
  const service = new DemoTradingService({
    tradingLabService: lab,
    candleSource: { async getCandles() { return candles(); } },
    stateCache: new MemoryStateCache(),
    symbols: ["BTCUSDT", "ETHUSDT"],
    reservedStrategyIds: ["mindset_v1"],
    logger: QUIET,
  });

  const cycle = await service.runOnce();
  assert.equal(cycle.status, "complete");
  const mindsetRuns = cycle.results.filter((row) => row.strategyId === "mindset_v1");
  assert.equal(mindsetRuns.length, 2, "the contested strategy is cycled on every market like any other");
  assert.deepEqual(mindsetRuns.map((row) => row.symbol).sort(), ["BTCUSDT", "ETHUSDT"]);
});

/* ── The per-account status panel ─────────────────────────── */

test("one account watches many markets through one ledger", () => {
  const service = new DemoTradingService({
    tradingLabService: tempLab(),
    candleSource: { async getCandles() { return candles(); } },
    stateCache: new MemoryStateCache(),
    symbols: ["BTCUSDT", "ETHUSDT", "SOLUSDT"],
    logger: QUIET,
  });

  // Three markets multiply RUNNERS, never accounts: the whole point is that
  // SMC gets a wider search for its setup, not three separate balances.
  assert.equal(service.runnersFor("smc_v1").length, 3);
  assert.deepEqual(service.runnersFor("smc_v1").map((one) => one.symbol), ["BTCUSDT", "ETHUSDT", "SOLUSDT"]);
  assert.equal(service.statusFor("smc_v1").marketsWatched, 3);
  assert.deepEqual(service.statusFor("smc_v1").timeframesWatched, ["1h"]);
});

test("the status panel separates a silent strategy from a dead runner", async () => {
  const lab = tempLab();
  const rows = candles();
  const source = { async getCandles() { return rows; } };
  const service = new DemoTradingService({
    tradingLabService: lab,
    candleSource: source,
    stateCache: new MemoryStateCache(),
    symbols: ["BTCUSDT"],
    logger: QUIET,
  });
  service._runners.clear();
  service._runners.set("mindset_v1|BTCUSDT|1h", runner({ id: "mindset_v1", lab, source, evaluate: () => signal("FLAT") }));

  await service.runOnce();          // baseline
  rows.push(candle(130, { close: 100 }));
  await service.runOnce();          // one real evaluation

  const status = service.statusFor("mindset_v1");
  // Zero trades, but the panel proves the runner is alive and the strategy
  // simply had no setup — the distinction the trade count alone destroys.
  assert.equal(status.counters.candlesProcessed, 1);
  assert.equal(status.counters.signalsGenerated, 0);
  assert.equal(status.counters.tradesExecuted, 0);
  assert.equal(status.counters.signalsBlockedByRisk, 0);
  assert.equal(status.counters.executionErrors, 0);
  assert.equal(status.demoTradingStatus, "TRADING");
});

test("counters record a trade and an execution fault as different facts", async () => {
  const lab = tempLab();
  const rows = candles();
  const source = { async getCandles() { return rows; } };
  const service = new DemoTradingService({
    tradingLabService: lab,
    candleSource: source,
    stateCache: new MemoryStateCache(),
    symbols: ["BTCUSDT"],
    logger: QUIET,
  });
  service._runners.clear();
  service._runners.set("mindset_v1|BTCUSDT|1h", runner({ id: "mindset_v1", lab, source, evaluate: () => signal("LONG") }));
  service._runners.set("smc_v1|BTCUSDT|1h", runner({
    id: "smc_v1", lab, source, evaluate: () => { throw new Error("SMC test failure"); },
  }));

  await service.runOnce();
  rows.push(candle(130, { close: 100 }));
  await service.runOnce();

  const traded = service.statusFor("mindset_v1");
  assert.equal(traded.counters.signalsGenerated, 1);
  assert.equal(traded.counters.tradesExecuted, 1);
  assert.equal(traded.demoTradingStatus, "IN_POSITION");

  const broken = service.statusFor("smc_v1");
  assert.equal(broken.counters.executionErrors, 1);
  assert.equal(broken.healthStatus, "ERROR");
  assert.equal(broken.demoTradingStatus, "ERROR");
  assert.equal(broken.counters.tradesExecuted, 0);
});

test("resetting an account clears every market it watches", () => {
  const service = new DemoTradingService({
    tradingLabService: tempLab(),
    candleSource: { async getCandles() { return candles(); } },
    stateCache: new MemoryStateCache(),
    symbols: ["BTCUSDT", "ETHUSDT"],
    logger: QUIET,
  });
  const cleared = [];
  for (const one of service.runnersFor("smc_v1")) {
    one.clearState = () => cleared.push(one.symbol);
  }

  // A partial reset would zero the ledger while leaving other markets on their
  // pre-reset baselines, trading the fresh account on stale history.
  assert.equal(service.resetExperiment("smc_v1"), true);
  assert.deepEqual(cleared.sort(), ["BTCUSDT", "ETHUSDT"]);
  assert.equal(service.resetExperiment("shadow_bananagun_v1"), false);
});

/* ── Every strategy can actually reach execution ──────────── */

// Candles with enough history and shape for every registered strategy's warmup.
function realisticBars(count = 400) {
  const bars = [];
  for (let i = 0; i < count; i += 1) {
    const close = 100 + i * 0.3 + Math.sin(i / 7) * 4;
    bars.push({
      openTime: i * 3_600_000,
      closeTime: (i + 1) * 3_600_000 - 1,
      open: close - 0.2,
      high: close + 1.2,
      low: close - 1.2,
      close,
      volume: 1000 + (i % 7) * 120,
    });
  }
  return bars;
}

test("every strategy's real indicators produce a scoreable market state", () => {
  // The root cause: SMC, Donchian and VWAP report STRUCTURE (break of
  // structure, channel, stretch) rather than the generic ratios mindset_v1
  // happens to emit. Reading atrRatio/volumeRatio/macdBullish off a strategy's
  // own indicators therefore handed `undefined` into market state, and the
  // checklist threw on `state.volumeRatio.toFixed(1)` — so three of the four
  // demo accounts crashed the moment they produced a real signal.
  const { marketState, runChecklist } = require("../src/services/trading/checklist");
  const { contextAtBar } = require("../src/services/trading/backtest");
  const { getLiveResearchStrategy, listStrategies } = require("../src/services/trading/strategies");
  const config = makeTradingConfig();
  const bars = realisticBars();
  const context = contextAtBar(bars, config, { index: bars.length - 1 });

  for (const meta of listStrategies({ liveResearchEligible: true })) {
    const evaluation = getLiveResearchStrategy(meta.id).evaluate(bars, bars.length - 1, {});
    const indicators = evaluation.indicators || {};

    const state = marketState({
      regime: "TREND_UP",
      dailyBias: "BULLISH",
      atrRatio: indicators.atrRatio ?? context.atrRatio,
      volumeRatio: indicators.volumeRatio ?? context.volumeRatio,
      macdBullish: indicators.macdBullish ?? context.macdBullish,
    });

    assert.ok(Number.isFinite(state.atrRatio), `${meta.id} produced a non-numeric atrRatio`);
    assert.ok(Number.isFinite(state.volumeRatio), `${meta.id} produced a non-numeric volumeRatio`);
    assert.doesNotThrow(
      () => runChecklist({ symbol: "BTCUSDT", direction: "LONG", price: 100, atr: 2 }, state),
      `${meta.id} cannot be scored`,
    );
  }
});

test("an explicit undefined never defeats a market-state default", () => {
  const { marketState } = require("../src/services/trading/checklist");
  // Object spread would otherwise make these undefined rather than leaving the
  // defaults in place, which is exactly how the demo accounts broke.
  const state = marketState({ atrRatio: undefined, volumeRatio: undefined, macdBullish: undefined });
  assert.equal(state.atrRatio, 1);
  assert.equal(state.volumeRatio, 1);
  assert.equal(state.macdBullish, null);
  // A caller that genuinely means "not measured" still says so with null.
  assert.equal(marketState({ fundingRate: null }).fundingRate, null);
});

for (const strategyId of ["smc_v1", "donchian_breakout_v1", "vwap_reversion_v1", "mindset_v1"]) {
  test(`${strategyId} opens a position in its own account when it signals`, async () => {
    const lab = tempLab();
    const cache = new MemoryStateCache();
    const rows = realisticBars();
    // The real strategy definition, with only the entry decision forced — its
    // genuine indicator payload is what reaches execution, which is the thing
    // that used to crash.
    const real = getLiveResearchStrategy(strategyId);
    const definition = {
      ...real,
      evaluate: (bars, index, ctx) => {
        const evaluation = real.evaluate(bars, index, ctx);
        return { ...evaluation, signal: "LONG", reasons: [`${strategyId} setup confirmed`] };
      },
    };
    const subject = new CandleLiveResearchRunner({
      definition,
      tradingLabService: lab,
      candleSource: { async getCandles() { return rows; } },
      stateCache: cache,
      symbol: "BTCUSDT",
      timeframe: "1h",
      logger: QUIET,
    });

    await startExperiment(subject);
    rows.push({
      openTime: 400 * 3_600_000,
      closeTime: 401 * 3_600_000 - 1,
      open: 220, high: 222, low: 219, close: 221, volume: 1200,
    });
    await subject.runOnce();

    const status = subject.status();
    assert.notEqual(status.runnerStatus, "ERROR", `${strategyId} errored: ${status.lastError}`);
    assert.equal(
      status.currentIntent.reason && /toFixed|undefined/.test(status.currentIntent.reason),
      false,
      `${strategyId} failed on a code error reported as a trade refusal: ${status.currentIntent.reason}`,
    );

    const positions = lab.strategyLedger(strategyId).getOpenPositions();
    assert.equal(positions.length, 1, `${strategyId} did not open its own position`);
    assert.equal(positions[0].executionOwner, "live-research");

    // And only its own account — a demo account is one strategy's evidence.
    for (const other of ["smc_v1", "donchian_breakout_v1", "vwap_reversion_v1", "mindset_v1"]) {
      if (other === strategyId) continue;
      assert.equal(lab.strategyLedger(other).getOpenPositions().length, 0, `${strategyId} leaked into ${other}`);
    }
  });
}

/* ── Many markets, one ledger per strategy ────────────────── */

test("a signal on a non-BTC pair opens a position in that strategy's one account", async () => {
  const lab = tempLab();
  const rows = { BTCUSDT: realisticBars(), ETHUSDT: realisticBars(), SOLUSDT: realisticBars() };
  const service = new DemoTradingService({
    tradingLabService: lab,
    candleSource: { async getCandles(symbol) { return rows[symbol]; } },
    stateCache: new MemoryStateCache(),
    symbols: ["BTCUSDT", "ETHUSDT", "SOLUSDT"],
    logger: QUIET,
  });

  // Only SOL's runner is given a signalling strategy, and it is the real SMC
  // definition with just its entry decision forced — so the whole path from a
  // non-BTC candle through to the ledger is exercised.
  const real = getLiveResearchStrategy("smc_v1");
  const forced = {
    ...real,
    evaluate: (bars, index, ctx) => ({ ...real.evaluate(bars, index, ctx), signal: "LONG", reasons: ["forced"] }),
  };
  service._runners.get("smc_v1|SOLUSDT|1h").definition = forced;

  await service.runOnce();
  const newBar = {
    openTime: 400 * 3_600_000, closeTime: 401 * 3_600_000 - 1,
    open: 220, high: 222, low: 219, close: 221, volume: 1200,
  };
  for (const symbol of Object.keys(rows)) rows[symbol] = [...rows[symbol], newBar];
  await service.runOnce();

  // One account, one ledger, and the position carries the market it came from.
  const positions = lab.strategyLedger("smc_v1").getOpenPositions();
  assert.equal(positions.length, 1, "the SOL signal did not reach the SMC account");
  assert.equal(positions[0].symbol, "SOLUSDT");

  const status = service.statusFor("smc_v1");
  assert.equal(status.marketsWatched, 3);
  assert.equal(status.counters.candlesProcessed, 3, "every market processed its candle");
  assert.equal(status.counters.tradesExecuted, 1);
  assert.deepEqual(status.openMarkets, ["SOLUSDT"]);
  assert.equal(status.demoTradingStatus, "IN_POSITION");
});

test("two strategies trading the same pair stay financially isolated", async () => {
  const lab = tempLab();
  const rows = realisticBars();
  const source = { async getCandles() { return rows; } };
  const service = new DemoTradingService({
    tradingLabService: lab,
    candleSource: source,
    stateCache: new MemoryStateCache(),
    symbols: ["BTCUSDT"],
    logger: QUIET,
  });
  service._runners.clear();
  for (const id of ["smc_v1", "donchian_breakout_v1"]) {
    service._runners.set(`${id}|BTCUSDT|1h`, runner({ id, lab, source, evaluate: () => signal("LONG") }));
  }

  await service.runOnce();
  rows.push({ openTime: 400 * 3_600_000, closeTime: 401 * 3_600_000 - 1, open: 220, high: 222, low: 219, close: 221, volume: 1200 });
  await service.runOnce();

  const smc = lab.strategyLedger("smc_v1");
  const donchian = lab.strategyLedger("donchian_breakout_v1");
  assert.equal(smc.getOpenPositions().length, 1);
  assert.equal(donchian.getOpenPositions().length, 1);
  assert.notEqual(smc.book, donchian.book, "the two accounts must not share a ledger");
  // Same pair, same bar — and neither account's balance reflects the other's
  // exposure. Sharing a book would make each strategy's drawdown the other's.
  assert.equal(smc.readAccount().startingBalance, donchian.readAccount().startingBalance);
  assert.equal(smc.getRiskState().openPositions, 1);
  assert.equal(donchian.getRiskState().openPositions, 1);
});

test("an execution fault reports ERROR, never a risk refusal", async () => {
  // Reporting a crash as "blocked" told the dashboard the strategy had been
  // refused on its merits while execution had actually thrown — the account
  // read BLOCKED_BY_RISK with health RUNNING, the most misleading pair of
  // words this system could produce.
  const lab = tempLab();
  lab.executeLiveResearch = async () => { throw new Error("ledger exploded"); };
  const cache = new MemoryStateCache();
  const rows = realisticBars();
  const subject = runner({
    lab,
    cache,
    source: { async getCandles() { return rows; } },
    evaluate: () => signal("LONG"),
  });

  await startExperiment(subject);
  rows.push({ openTime: 400 * 3_600_000, closeTime: 401 * 3_600_000 - 1, open: 220, high: 222, low: 219, close: 221, volume: 1200 });
  await subject.runOnce();

  const status = subject.status();
  assert.notEqual(status.runnerStatus, "BLOCKED_BY_RISK", "a crash must not be reported as a risk decision");
  assert.match(status.currentIntent.reason, /ledger exploded/);
});

test("an account that runs out of money opens nothing new but still closes what it holds", async () => {
  const lab = tempLab();
  const ledger = lab.strategyLedger("smc_v1");
  const enter = (symbol) => lab.executeLiveResearch({
    strategyId: "smc_v1", symbol, direction: "LONG", entryPrice: 100, atr: 2, state: { ...TRADEABLE_STATE },
  });
  const drain = (balance) => {
    const account = ledger.getAccount();
    account.balance = balance;
    ledger.saveAccount(account);
  };

  drain(1);
  assert.ok((await enter("BTCUSDT")).opened, "a dollar left is still an account");

  drain(0);
  const refused = await enter("ETHUSDT");
  assert.equal(refused.opened, null);
  assert.equal(refused.accountSafety.code, "OUT_OF_FUNDS");
  assert.equal(refused.refusedValidSignal, true);

  const [position] = ledger.getOpenPositions();
  await ledger.closePosition(position.id, { exitPrice: 110, reason: "TARGET" });
  assert.equal(ledger.getOpenPositions().length, 0);
  assert.ok(ledger.getRiskState().equity > 0, "a winning exit puts money back");
  assert.ok((await enter("ETHUSDT")).opened);

  // Judged on equity: an open loss bigger than the balance counts too.
  const [losing] = ledger.getOpenPositions();
  const positions = ledger.getPositions();
  positions.find((one) => one.id === losing.id).unrealizedPnl = -1e6;
  ledger.savePositions(positions);
  assert.equal((await enter("SOLUSDT")).accountSafety.code, "OUT_OF_FUNDS");
});

test("archiving preserves the open position until its stop and prevents re-entry until reactivated", async () => {
  const lab = tempLab();
  const rows = candles();
  const subject = runner({ lab, source: { getCandles: async () => rows }, evaluate: () => signal("LONG") });
  const ledger = lab.strategyLedger("mindset_v1");
  await startExperiment(subject);
  rows.push(candle(130));
  await subject.runOnce();
  const original = ledger.getOpenPositions()[0];
  assert.ok(original);
  lab.archive.set("trial-1", true);
  assert.equal(ledger.getOpenPositions()[0].id, original.id);
  await assert.rejects(lab.resetExperiment("mindset_v1"), /Archived/);
  await assert.rejects(lab.executeLiveResearch({ strategyId: "mindset_v1" }), /Archived/);
  rows.push(candle(131, { low: original.stopLoss }));
  await subject.runOnce();
  assert.equal(ledger.getHistory()[0].id, original.id);
  assert.equal(ledger.getOpenPositions().length, 0);
  lab.archive.set("trial-1", false);
  rows.push(candle(132));
  await subject.runOnce();
  assert.equal(ledger.getOpenPositions().length, 1);
  assert.equal(ledger.getHistory().length, 1);
});
