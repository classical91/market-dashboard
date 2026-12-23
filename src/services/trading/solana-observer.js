"use strict";

// Public reads only. The state file holds unfinished samples across restarts.
// An entry snapshot is frozen before observing its outcome.
const fs = require("node:fs");
const path = require("node:path");
const { datasetPath } = require("./bananagun-event-replay");

const MIN = 60000;
const POOLS = "https://api.geckoterminal.com/api/v2/networks/solana";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const address = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const numeric = x => x == null || x === "" || !Number.isFinite(Number(x)) ? null : Number(x);
const iso = t => new Date(t).toISOString();

async function get(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(9000), redirect: "error" });
  if (!response.ok) throw new Error(new URL(url).hostname + " HTTP " + response.status);
  return response.json();
}

function pools(payload) {
  if (!Array.isArray(payload?.data)) throw new Error("Invalid Solana pool response");
  return payload.data.flatMap(row => {
    const a = row.attributes;
    const mint = row.relationships?.base_token?.data?.id?.replace(/^solana_/, "");
    if (!address.test(mint) || !address.test(a?.address) || !Number.isFinite(Date.parse(a.pool_created_at))) return [];
    return [{ mint, pool: a.address, symbol: String(a.name || mint).split(" / ")[0].slice(0, 40),
      created: Date.parse(a.pool_created_at), price: numeric(a.base_token_price_usd),
      liquidity: numeric(a.reserve_in_usd), change: numeric(a.price_change_percentage?.m5),
      volume: numeric(a.volume_usd?.m5) }];
  });
}

async function safety(read, mint) {
  const report = await read("https://api.rugcheck.xyz/v1/tokens/" + mint + "/report");
  if (report.mint !== mint) throw new Error("Token report mismatch");
  const holders = (report.topHolders || []).map(h => numeric(h.pct));
  const risk = numeric(report.score_normalised);
  const fee = numeric(report.transferFee?.pct);
  const flags = report.rugged !== false || !Array.isArray(report.risks) ||
    report.risks.some(r => /honeypot|freeze authority|non.transferable/i.test(r.name));
  const data = { top_holder_pct: holders.length && !holders.includes(null) ? Math.max(...holders) : null,
    contract_risk_score: risk, buy_tax_pct: fee, sell_tax_pct: fee, honeypot: flags,
    sellable: false, safety_source: "RugCheck flags and Jupiter round-trip quote only" };
  if (flags || risk == null || risk > 35 || fee !== 0 || data.top_holder_pct == null || data.top_holder_pct > 20) return data;
  const quote = (from, to, amount) => read("https://lite-api.jup.ag/swap/v1/quote?inputMint=" + from +
    "&outputMint=" + to + "&amount=" + amount + "&slippageBps=200");
  const buy = await quote(USDC, mint, "100000000");
  if (buy.inputMint !== USDC || buy.outputMint !== mint || !/^[1-9]\d*$/.test(buy.outAmount)) return data;
  const sell = await quote(mint, USDC, buy.outAmount);
  if (sell.inputMint === mint && sell.outputMint === USDC && sell.inAmount === buy.outAmount) {
    data.round_trip_usd = numeric(sell.outAmount) / 1e6;
    data.sellable = data.round_trip_usd >= 95;
  }
  return data;
}

class SolanaObserver {
  constructor({ dataDir, read = get, now = Date.now, paused = () => false }) {
    this.file = datasetPath(dataDir, "trial6_solana");
    this.stateFile = path.join(path.dirname(this.file), "observer.json");
    this.read = read;
    this.now = now;
    this.paused = paused;
    this.state = { active: [], discovered: 0, completed: 0, unchecked: 0, incomplete: 0, screened: 0 };
    if (fs.existsSync(this.stateFile)) this.state = JSON.parse(fs.readFileSync(this.stateFile, "utf8"));
  }
  status() {
    const { active, ...counts } = this.state;
    return { ...counts, tracking: active.length, paused: this.paused() };
  }
  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.stateFile + ".tmp", JSON.stringify(this.state));
    fs.renameSync(this.stateFile + ".tmp", this.stateFile);
  }
  async tick() {
    if (this.busy || this.paused()) return;
    this.busy = true;
    const state = this.state;
    state.lastAttempt = iso(this.now());
    state.error = null;
    try {
      const ids = state.active.map(x => x.first.pool);
      if (ids.length) {
        const rows = pools(await this.read(POOLS + "/pools/multi/" + ids.join(",")));
        const observed = this.now();
        for (const item of [...state.active]) {
          const row = rows.find(p => p.pool === item.first.pool && p.mint === item.first.mint);
          const age = (observed - item.first.created) / MIN;
          const elapsed = item.entry ? (observed - Date.parse(item.entry.signal_timestamp)) / MIN : 0;
          if (item.entry ? elapsed > 40 : age > 32) {
            state.incomplete++;
            state.active.splice(state.active.indexOf(item), 1);
            continue;
          }
          if (!row || row.price === null || row.price < 0) continue;
          item.peak = Math.max(item.peak, row.price);
          if (!item.entry && age >= 20 && row.price > 0) {
            let checks = {};
            if (row.liquidity >= 75000) {
              try {
                checks = await safety(this.read, row.mint);
                state.screened++;
              } catch (err) {
                state.error = "Safety unavailable: " + err.message;
                continue;
              }
            } else state.unchecked++;
            const time = iso(this.now());
            item.entry = { id: row.pool, chain: "solana", symbol: row.symbol, token_address: row.mint, pair_address: row.pool,
              signal_timestamp: time, observed_at: time, safety_observed_at: time, price_observed_at: iso(observed),
              token_age_minutes: age, entry_price_usd: row.price, liquidity_usd: row.liquidity,
              liquidity_growth_pct: row.liquidity == null ? null : 100 * (row.liquidity / item.first.liquidity - 1),
              peak_gain_pct: 100 * (item.peak / item.first.price - 1), pullback_pct: 100 * (1 - row.price / item.peak),
              change_5m_pct: row.change, volume_5m_usd: row.volume, discovery: item.first,
              ...checks, confluence_score: checks.sellable ? 100 - checks.contract_risk_score : 0 };
            this.save();
          } else if (item.entry && elapsed >= 30) {
            const event = { ...item.entry, outcome: { exit_timestamp: iso(observed), exit_price_usd: row.price } };
            fs.appendFileSync(this.file, JSON.stringify(event) + "\n");
            state.completed++;
            state.active.splice(state.active.indexOf(item), 1);
            this.save();
          }
        }
      }
      const latest = pools(await this.read(POOLS + "/new_pools"));
      const now = this.now();
      // Sample one new pool per cycle, selected only on discovery liquidity.
      const first = latest.filter(p => p.price > 0 && p.liquidity > 0 && now >= p.created &&
        now - p.created <= 10 * MIN && !state.active.some(x => x.first.mint === p.mint))
        .sort((a, b) => b.liquidity - a.liquidity)[0];
      if (first && state.active.length < 16 && !this.paused()) {
        state.active.push({ first: { ...first, observedAt: iso(now) }, peak: first.price });
        state.discovered++;
      }
      state.lastFetch = iso(now);
    } catch (err) {
      state.error = err.message;
    } finally {
      this.busy = false;
      this.save();
    }
  }
  start() {
    if (this.timer) return;
    const run = () => this.tick().then(() => {
      if (this.state.error) console.warn("[SolanaObserver]", this.state.error);
      else if (!this.reported) {
        console.log("[SolanaObserver] Public feed checked, tracking", this.state.active.length);
        this.reported = true;
      }
    }).catch(err => console.error("[SolanaObserver]", err.message));
    this.timer = setInterval(run, 5 * MIN);
    this.timer.unref();
    run();
  }
}
module.exports = { SolanaObserver };
