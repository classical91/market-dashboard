"use strict";

// Test profiles — a named round of backtesters, tested together.
//
// A profile answers "what did we try, on which timeframes, at what cost, and
// how did it go?". Starting a new round means adding an entry here rather than
// replacing the last one, so a failed trial stays on the record beside the one
// that followed it.
//
// To add a profile: register its strategies in ./strategies/index.js, then add
// an entry below. The registry checks at load that every strategy belongs to
// exactly one profile.
//
//   timeframes    what its demo accounts watch. null follows
//                 LIVE_RESEARCH_TIMEFRAMES.
//   costScenario  fees and slippage charged to its demo accounts, when the
//                 deployment has not configured its own. null charges only what
//                 the deployment configures, which by default is nothing.
//   executionMode the replay mode the Lab preselects.
//   archiveTest   the result of scripts/profile-backtest.js, shown on each card
//                 so an account that has not traded yet still has a track
//                 record. Only the period that was NOT used to choose anything.

const PROFILES = Object.freeze([
  {
    id: "trial-1",
    name: "Trial 1",
    label: "Original strategies",
    summary: "The first round. Kept as the record of what was tried.",
    timeframes: null,
    costScenario: null,
    executionMode: "shared",
    strategyIds: [
      "mindset_v1",
      "smc_v1",
      "shadow_bananagun_v1",
      "donchian_breakout_v1",
      "vwap_reversion_v1",
      "bb_mean_reversion_v4",
      "ema_vwap_rsi_v1",
    ],
  },
  {
    id: "trial-2",
    name: "Trial 2",
    label: "Published high-win-rate and trend systems",
    summary:
      "Five of the best-known high-win-rate systems beside four trend systems, on 4h and 1D candles with fees charged. A high win rate is not the same as a profit: compare the expectancy.",
    timeframes: ["4h", "1D"],
    costScenario: "baseline",
    executionMode: "demo",
    strategyIds: [
      "squeeze_breakout_v1",
      "money_flow_v1",
      "ichimoku_cloud_v1",
      "supertrend_adx_v1",
      "triple_rsi_v1",
      "double_seven_v1",
      "connors_crsi_v1",
      "ibs_reversion_v1",
      "connors_rsi2_v1",
    ],
    archiveTest: {
      timeframe: "4h",
      period: "Jul 2025 to Nov 2026",
      markets: 20,
      results: {
        squeeze_breakout_v1: { trades: 592, winRate: 34.5, expectancyR: 0.166, profitFactor: 1.42 },
        money_flow_v1: { trades: 1775, winRate: 35.5, expectancyR: 0.031, profitFactor: 1.08 },
        ichimoku_cloud_v1: { trades: 1422, winRate: 27.6, expectancyR: 0.022, profitFactor: 1.07 },
        supertrend_adx_v1: { trades: 755, winRate: 27.8, expectancyR: -0.159, profitFactor: 0.74 },
        triple_rsi_v1: { trades: 1025, winRate: 64, expectancyR: -0.04, profitFactor: 0.77 },
        double_seven_v1: { trades: 3391, winRate: 63.3, expectancyR: -0.026, profitFactor: 0.86 },
        connors_crsi_v1: { trades: 693, winRate: 61.9, expectancyR: -0.03, profitFactor: 0.81 },
        ibs_reversion_v1: { trades: 6332, winRate: 61.5, expectancyR: -0.03, profitFactor: 0.85 },
        connors_rsi2_v1: { trades: 2639, winRate: 61.0, expectancyR: -0.028, profitFactor: 0.78 },
      },
    },
  },
  {
    id: "trial-3",
    name: "Trial 3",
    label: "Squeeze Breakout filters",
    summary: "Compare the 4h control with volume, order flow, range break and all three together. Paper only. Paid AI off ($0). Each account starts at $10,000 and risks up to 0.5% per setup. New entries pause at 2% daily loss or 10% realized drawdown.",
    timeframes: ["4h"],
    costScenario: "baseline",
    executionMode: "demo",
    archiveTest: {
      timeframe: "4h",
      period: "Jul 2025 to Nov 2026",
      markets: 20,
      results: {
        trial3_control_v1: { trades: 592, winRate: 34.5, expectancyR: 0.166, profitFactor: 1.42, stressR: 0.138 },
        trial3_volume_v1: { trades: 295, winRate: 35.3, expectancyR: 0.361, profitFactor: 1.76, stressR: 0.332 },
        trial3_flow_v1: { trades: 457, winRate: 34.1, expectancyR: 0.108, profitFactor: 1.27, stressR: 0.081 },
        trial3_structure_v1: { trades: 338, winRate: 34.6, expectancyR: 0.202, profitFactor: 1.45, stressR: 0.175 },
        trial3_combined_v1: { trades: 204, winRate: 34.3, expectancyR: 0.183, profitFactor: 1.37, stressR: 0.155 },
      },
    },
    strategyIds: ["trial3_control_v1", "trial3_volume_v1", "trial3_flow_v1", "trial3_structure_v1", "trial3_combined_v1"],
  },
  {
    id: "trial-4",
    name: "Trial 4",
    label: "EMA and Bollinger retests",
    summary: "Eight strategies tested on 15m, 1h and 4h. None qualified for automatic paper trading. Use Backtest to replay their rules. Paid AI is off.",
    validation: require("./trial-four-results.json"),
    timeframes: ["4h"],
    costScenario: "baseline",
    executionMode: "demo",
    strategyIds: [
      "trial4_ema_control_v1", "trial4_ema_trend_v1", "trial4_ema_volume_v1", "trial4_ema_trail_v1",
      "trial4_bb_control_v1", "trial4_bb_relaxed_v1", "trial4_bb_range_v1", "trial4_bb_reentry_v1",
    ],
  },
  {
    id: "trial-5", name: "Trial 5", label: "Technical strategy retests",
    summary: "Only Donchian Retest qualified for automatic paper trading on 4h candles. The other variants are replay only. Paid AI is off.",
    timeframes: ["4h"], costScenario: "baseline", executionMode: "demo",
    validation: require("./trial-five-results.json"),
    controls: ["mindset_v1", "smc_v1", "donchian_breakout_v1", "vwap_reversion_v1"],
    strategyIds: [
      "trial5_mind_trend", "trial5_mind_sweep", "trial5_mind_higher",
      "trial5_smc_block", "trial5_smc_grab", "trial5_smc_displacement",
      "trial5_don_volume", "trial5_don_retest", "trial5_don_trail",
      "trial5_vwap_range", "trial5_vwap_exhaustion", "trial5_vwap_dynamic",
    ],
  },
  {
    id: "trial-6", name: "Trial 6", label: "Solana pool research",
    summary: "Read-only collection. No orders or paid AI. A sell quote is evidence of a route, not a guarantee of execution. Smart wallet data is unavailable.",
    timeframes: [], executionMode: "demo", costScenario: null,
    strategyIds: ["trial6_baseline", "trial6_liquidity", "trial6_accumulation", "trial6_momentum", "trial6_pullback", "trial6_combined"],
  },
]);

const PROFILE_BY_STRATEGY = new Map();
for (const profile of PROFILES) {
  for (const id of profile.strategyIds) {
    if (PROFILE_BY_STRATEGY.has(id)) throw new Error(`Strategy "${id}" is in more than one profile`);
    PROFILE_BY_STRATEGY.set(id, profile);
  }
}

function getProfile(id) {
  const profile = PROFILES.find((one) => one.id === id);
  if (!profile) throw new Error(`Unknown profile "${id}" (expected one of ${PROFILES.map((p) => p.id).join(", ")})`);
  return profile;
}

function profileFor(strategyId) {
  return PROFILE_BY_STRATEGY.get(String(strategyId)) || null;
}

// Every registered strategy in one profile, and no profile naming a strategy
// that does not exist: either would make an account silently vanish.
function assertProfilesCover(strategyIds) {
  const registered = new Set(strategyIds);
  const missing = strategyIds.filter((id) => !PROFILE_BY_STRATEGY.has(id));
  const unknown = [...PROFILE_BY_STRATEGY.keys()].filter((id) => !registered.has(id));
  if (missing.length) throw new Error(`Strategies missing from every profile: ${missing.join(", ")}`);
  if (unknown.length) throw new Error(`Profiles name unregistered strategies: ${unknown.join(", ")}`);
}

// Apply identical paper limits to replays and forward accounts. Keep tighter
// deployment limits and leave all other profiles unchanged.
function profileRiskConfig(strategyId, config) {
  if (!["trial-3", "trial-4", "trial-5"].includes(profileFor(strategyId)?.id)) return config;
  const maxRiskPerTrade = Math.min(config.maxRiskPerTrade, 0.005);
  return {
    ...config, accountSize: 10000, maxRiskPerTrade, riskUsdPerTrade: 10000 * maxRiskPerTrade,
    dailyLossLimitPct: Math.min(config.dailyLossLimitPct, 2), realizedDrawdownLimitPct: 10,
  };
}

// The limits a one-account-many-markets book runs under, shared by the live demo
// accounts and the shared-account replay so the two cannot drift apart. The
// position-count cap is raised to what the risk budget allows; see the comment
// at its use in trading-lab.js for why.
function multiMarketConfig(config) {
  return {
    ...config,
    maxOpenPositions: Math.max(config.maxOpenPositions, Math.ceil(config.maxTotalRisk / config.maxRiskPerTrade)),
  };
}

// Trials that start archived when no preference has been saved. Trial 5's
// Donchian Retest lost money over July 2025 to November 2026; see the shared-
// account replay in docs/trading-lab.md.
const DEFAULT_ARCHIVED_TRIALS = Object.freeze(["trial-1", "trial-5"]);

module.exports = { DEFAULT_ARCHIVED_TRIALS, multiMarketConfig, profileRiskConfig, PROFILES, getProfile, profileFor, assertProfilesCover };
