"use strict";

const { shadowBananagunV1: base } = require("./shadow-bananagun-v1");

function eventStrategy(key, name, rule, accepts) {
  return {
    ...base, id: "trial6_" + key, name, accepts,
    description: rule + " Solana event replay. Uses observed safety and quote data, with a 30-minute outcome.",
    shortDescription: rule,
    datasetAvailability: { mode: "event-replay", required: "Solana safety and outcome snapshots",
      productionStatus: "See the Trial 6 collection status on Accounts" },
    describeRules() {
      return { ...base.describeRules(), looksFor: rule, longEntry: "Safety checks and a two-way quote required",
        target: "Price observed after 30 minutes", positionSizing: "$100 simulated" };
    },
  };
}
const growth = e => e.liquidity_growth_pct >= 20;
const momentum = e => e.change_5m_pct >= 5 && e.volume_5m_usd >= 5000;
module.exports = [
  eventStrategy("baseline", "BG 01 · Baseline", "Solana safety and liquidity filters with simulated costs.", () => true),
  eventStrategy("liquidity", "BG 02 · Liquidity", "Require liquidity growth of at least 20% since discovery.", growth),
  eventStrategy("accumulation", "BG 03 · Smart wallets", "Require verified net buying by two tracked addresses before entry.", e =>
    e.tracked_net_buyers >= 2 && Date.parse(e.tracked_at) <= Date.parse(e.signal_timestamp) &&
    Date.parse(e.signal_timestamp) - Date.parse(e.tracked_at) <= 300000),
  eventStrategy("momentum", "BG 04 · Momentum", "Require a 5% gain and $5,000 traded over five minutes.", momentum),
  eventStrategy("pullback", "BG 05 · Pullback", "Require a 20% rally from discovery and a 5–20% retreat from the observed peak.", e =>
    e.peak_gain_pct >= 20 && e.pullback_pct >= 5 && e.pullback_pct <= 20),
  eventStrategy("combined", "BG 06 · Combined", "Require both momentum and liquidity growth with a risk score at most 20.", e =>
    growth(e) && momentum(e) && e.contract_risk_score <= 20),
];
