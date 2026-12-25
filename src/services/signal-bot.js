// Background signal bot: periodically re-runs the Signal Screener and
// Pattern Scanner and pushes Telegram alerts whenever something *changes
// state* — a confluence signal flips (FLAT -> LONG), a pattern reaches
// breakout, or a fresh divergence appears. Only transitions are alerted —
// never the standing state — so a signal that stays LONG for three days
// produces exactly one message, not one per scan.
//
// Last-known state is persisted to disk, so a redeploy diffs against the
// state from before the restart instead of re-baselining and going silent
// (or worse, re-alerting everything currently non-FLAT).
//
// Every newly-detected pattern/divergence instance is also logged to the
// PatternTrackerService with its entry price, so their real-world hit rate
// can be measured later instead of trusting the heuristics blind.
const { candleToleranceMs, intervalMs } = require("./data-freshness");

const STATE_TTL_MS = 100 * 365 * 24 * 60 * 60 * 1000;
const STATE_KEY = "signal-bot:last-signals";
const DELIVERY_KEY = "pendingTelegram";
const DELIVERY_TTL_MS = 24 * 60 * 60 * 1000;
// A trendline is refitted every bar, so one setup can "cross" again a bar or
// two later (break, slip back inside, break again). The walk-forward
// backtest (scripts/pattern-backtest.js) found about 15% of breakouts repeat
// the same pattern and direction within 6 bars, mostly 2 bars later.
// Within this many bars a repeat is the same setup: no second alert or
// tracker entry.
const BREAKOUT_COOLDOWN_BARS = 6;
// Heartbeat: when the last scan started and finished, kept apart from the
// market state so a restart can tell how long scanning was down. The audit
// found an 11-hour stretch (2026-12-20) where nothing was scanned and nothing
// said so; the Track Record simply had a hole in it.
const HEARTBEAT_KEY = "signal-bot:heartbeat";
// A scan is overdue once two intervals have passed without one finishing,
// plus a margin for a slow cycle (25 tokens x 3 timeframes on a busy API).
const STALE_MARGIN_MS = 5 * 60 * 1000;

function staleAfterMs(intervalMs) {
  return 2 * intervalMs + STALE_MARGIN_MS;
}

function formatDuration(ms) {
  const minutes = Math.max(1, Math.round(ms / 60000));
  if (minutes < 120) return `${minutes} min`;
  const hours = ms / 3_600_000;
  return hours < 48 ? `${hours.toFixed(1)} h` : `${(hours / 24).toFixed(1)} days`;
}

function utcStamp(ms) {
  return `${new Date(ms).toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

class SignalBotService {
  constructor({
    signalScreenerService,
    patternScannerService,
    telegramService,
    patternTrackerService,
    tradeBridge,
    stateCache,
    intervalMs,
    timeframes,
    minChecks,
    // Optional. When wired, the bot watches the same token universes the
    // Settings page configures for the Directional Bias and Pattern Scanner
    // pages, so an alert can never name a row the dashboard stopped showing.
    // Without it both scanners keep their own default lists.
    screenerSettingsService,
    // Optional. When true, the bot posts a short Telegram notice to its alert
    // chats when scanning stops and when it resumes. The health status itself
    // (status(), /api/pattern-tracker/bot-health) is kept either way.
    healthAlerts,
    now,
  }) {
    this._screener = signalScreenerService;
    this._patternScanner = patternScannerService;
    this._telegram = telegramService;
    this._tracker = patternTrackerService;
    this._bridge = tradeBridge && tradeBridge.active ? tradeBridge : null;
    this._stateCache = stateCache;
    this._intervalMs = intervalMs || 15 * 60 * 1000;
    this._timeframes = timeframes && timeframes.length ? timeframes : ["4h", "1D"];
    this._minChecks = minChecks || 4;
    this._screenerSettings = screenerSettingsService || null;
    this._timer = null;
    this._watchdog = null;
    this._running = false;
    this._healthAlerts = Boolean(healthAlerts);
    this._now = typeof now === "function" ? now : Date.now;
    this._startedAt = null;
    this._scanStartedAt = null;
    this._lastFinishedAt = null;
    this._lastDurationMs = null;
    this._lastErrors = [];
    this._consecutiveErrorScans = 0;
    this._lastGap = null;
    this._alertedState = null;
    // The heartbeat from before this process started, read once: it is what
    // tells the first scan after a restart how long scanning was down.
    this._previousHeartbeat = null;
    this._heartbeatLoaded = false;
  }

  _loadHeartbeat() {
    if (this._heartbeatLoaded) return;
    this._heartbeatLoaded = true;
    const heartbeat = this._stateCache.get(HEARTBEAT_KEY);
    if (heartbeat && Number.isFinite(heartbeat.lastFinishedAt)) {
      this._previousHeartbeat = heartbeat;
      this._lastFinishedAt = heartbeat.lastFinishedAt;
      if (heartbeat.lastGap) this._lastGap = heartbeat.lastGap;
    }
  }

  // Health of the scan loop, for the Track Record page and the watchdog.
  //   disabled — the loop was never started (no Telegram, or switched off)
  //   starting — started, first scan not finished yet, not overdue
  //   ok       — the last scan finished on time and without scanner errors
  //   degraded — scans are finishing, but the last one had scanner errors
  //   stale    — no scan has finished for two intervals
  //   stuck    — a scan has been running for longer than that
  status() {
    this._loadHeartbeat();
    const now = this._now();
    const limit = staleAfterMs(this._intervalMs);
    const running = this._scanStartedAt != null;
    // Only scans this process finished count as on time: a heartbeat from
    // before a restart says when scanning stopped, not that it is running.
    const finishedHere = this._lastFinishedAt != null && this._lastFinishedAt >= this._startedAt;
    let state;
    if (!this._timer) state = "disabled";
    else if (running) {
      if (now - this._scanStartedAt > limit) state = "stuck";
      else if (!finishedHere) state = "starting";
      else state = this._lastErrors.length ? "degraded" : "ok";
    } else if (!finishedHere) state = now - this._startedAt > limit ? "stale" : "starting";
    else if (now - this._lastFinishedAt > limit) state = "stale";
    else state = this._lastErrors.length ? "degraded" : "ok";
    const iso = (ms) => (ms == null ? null : new Date(ms).toISOString());
    return {
      state,
      enabled: this.enabled,
      running,
      intervalMs: this._intervalMs,
      staleAfterMs: limit,
      startedAt: iso(this._startedAt),
      scanStartedAt: iso(this._scanStartedAt),
      lastFinishedAt: iso(this._lastFinishedAt),
      lastDurationMs: this._lastDurationMs,
      sinceLastScanMs: this._lastFinishedAt == null ? null : now - this._lastFinishedAt,
      lastErrors: this._lastErrors.slice(),
      consecutiveErrorScans: this._consecutiveErrorScans,
      // The latest stretch with no scan, once scanning has resumed: from the
      // last scan before it to the first after it.
      lastGap: this._lastGap,
    };
  }

  // Runs on its own timer, so it still fires while a scan hangs. It only
  // reports: it never starts or cancels a scan.
  async checkHealth() {
    const health = this.status();
    const down = health.state === "stale" || health.state === "stuck";
    if (down && this._alertedState !== health.state) {
      this._alertedState = health.state;
      const since = health.state === "stuck" ? health.scanStartedAt : health.lastFinishedAt;
      const detail = health.state === "stuck"
        ? `a scan has been running since ${utcStamp(Date.parse(since))}`
        : since
          ? `no scan has finished since ${utcStamp(Date.parse(since))}`
          : `no scan has finished since it started at ${utcStamp(Date.parse(health.startedAt))}`;
      console.error(`[SignalBot] Health: ${health.state} — ${detail}`);
      await this._sendHealthNotice(`⚠️ <b>SIGNAL BOT</b>\nScanning has stopped: ${detail}. `
        + "No pattern or signal alerts are going out, and the Track Record is not being logged.");
    }
    return health;
  }

  async _sendHealthNotice(text) {
    if (!this._healthAlerts || !this._telegram?.configured) return;
    for (const delivery of this._telegram.alertDeliveries([text])) {
      try {
        await this._telegram.sendAlertDelivery(delivery);
      } catch (err) {
        console.error("[SignalBot] Health notice failed:", err.message);
      }
    }
  }

  _beginScan() {
    this._loadHeartbeat();
    this._scanStartedAt = this._now();
  }

  async _finishScan(errors) {
    const finishedAt = this._now();
    const limit = staleAfterMs(this._intervalMs);
    const previous = this._lastFinishedAt;
    const recovered = this._alertedState != null;
    if (previous != null && this._scanStartedAt - previous > limit) {
      this._lastGap = {
        from: new Date(previous).toISOString(),
        to: new Date(finishedAt).toISOString(),
        durationMs: finishedAt - previous,
      };
    }
    this._lastDurationMs = finishedAt - this._scanStartedAt;
    this._lastFinishedAt = finishedAt;
    this._lastErrors = errors;
    this._consecutiveErrorScans = errors.length ? this._consecutiveErrorScans + 1 : 0;
    this._scanStartedAt = null;
    this._alertedState = null;
    this._stateCache.set(HEARTBEAT_KEY, {
      lastStartedAt: finishedAt - this._lastDurationMs,
      lastFinishedAt: finishedAt,
      lastGap: this._lastGap,
    }, STATE_TTL_MS);
    const gap = this._lastGap && this._lastGap.to === new Date(finishedAt).toISOString() ? this._lastGap : null;
    if (gap) {
      console.warn(`[SignalBot] Health: scanning resumed after ${formatDuration(gap.durationMs)} without a scan`);
      // A notice already went out for this outage only if this process saw it
      // start; after a restart the resume notice is the first word of it.
      await this._sendHealthNotice(`✅ <b>SIGNAL BOT</b>\nScanning resumed. No scan ran from `
        + `${utcStamp(previous)} to ${utcStamp(finishedAt)} (${formatDuration(gap.durationMs)}): `
        + "setups that formed and expired in that time were not alerted or logged.");
    } else if (recovered) {
      console.warn("[SignalBot] Health: scanning resumed");
    }
    if (errors.length) {
      console.warn(`[SignalBot] Health: scan finished with ${errors.length} scanner error(s)`);
    }
  }

  // The loop earns its keep either by alerting (Telegram) or by driving paper
  // trades through the Trading Lab bridge. Auto-marking rides along on a cycle
  // that is already happening; it is not on its own a reason to start scanning.
  get enabled() {
    return Boolean(
      (this._telegram && this._telegram.configured) || (this._bridge && this._bridge.requiresSchedule),
    );
  }

  start() {
    if (!this.enabled) {
      console.log("[SignalBot] Telegram not configured and trade bridge inactive — signal loop disabled");
      return;
    }
    if (this._timer) return;
    console.log(
      `[SignalBot] Watching ${this._timeframes.join(", ")} every ${Math.round(this._intervalMs / 60000)}m`,
    );
    this._startedAt = this._now();
    this._timer = setInterval(() => {
      this.runOnce().catch((err) => console.error("[SignalBot] Scan failed:", err.message));
    }, this._intervalMs);
    if (this._timer.unref) this._timer.unref();
    this._watchdog = setInterval(() => {
      this.checkHealth().catch((err) => console.error("[SignalBot] Health check failed:", err.message));
    }, Math.min(this._intervalMs, 5 * 60 * 1000));
    if (this._watchdog.unref) this._watchdog.unref();
    // First pass right away so a fresh deploy baselines (or diffs against
    // persisted state) without waiting a full interval.
    // Returned so a caller (tests) can wait for the first scan; server.js
    // does not.
    return this.runOnce().catch((err) => console.error("[SignalBot] Initial scan failed:", err.message));
  }

  stop() {
    if (this._timer) clearInterval(this._timer);
    if (this._watchdog) clearInterval(this._watchdog);
    this._timer = null;
    this._watchdog = null;
  }

  // Read per cycle rather than cached on the instance: the universes are
  // edited from Settings while the bot is running, and the next scan should
  // already respect the change. `undefined` leaves each scanner on its own
  // default list.
  _universe(screener) {
    return this._screenerSettings ? this._screenerSettings.getUniverse(screener) : undefined;
  }

  async _scanScreener(next, errors = []) {
    const transitions = [];
    const symbols = this._universe("directionalBias");
    for (const interval of this._timeframes) {
      const results = await this._screener.scanAll(interval, this._minChecks, { symbols }).catch((err) => {
        console.error(`[SignalBot] ${interval} Directional scan failed:`, err.message);
        errors.push(`${interval} Directional Bias scan: ${err.message}`);
        return [];
      });
      if (results.length && results.every((result) => result.error)) {
        errors.push(`${interval} Directional Bias scan: all ${results.length} token scans failed (${results[0].error})`);
      }
      for (const result of results) {
        if (result.error || !result.signal) continue;
        const key = `${result.symbol}:${interval}`;
        const last = next[key];
        next[key] = result.signal;
        // No prior state for this key (first ever scan, or a token newly
        // added to the list): record silently rather than "alerting" the
        // standing state.
        if (last == null || last === result.signal) continue;
        // The price rides along with the transition: the Trading Lab bridge
        // sizes its entry off it, and re-fetching later would enter at a
        // different price than the one the signal confirmed at.
        transitions.push({
          symbol: result.symbol,
          interval,
          from: last,
          to: result.signal,
          score: result.score,
          price: result.price ?? null,
          trendRegime: result.trendRegime || null,
          indicators: result.indicators || null,
        });
      }
    }
    return transitions;
  }

  async _scanPatterns(known, next, errors = []) {
    if (!this._patternScanner) return [];
    const events = [];
    const results = await this._patternScanner.scanAll({ symbols: this._universe("patternScanner") });
    // Each token reports its own fetch error; when every one fails the scan
    // saw no market at all (an exchange outage, a blocked host), which is a
    // scan that did not happen, not a quiet one.
    if (results.length && results.every((result) => result.error)) {
      errors.push(`Pattern scan: all ${results.length} token scans failed (${results[0].error})`);
    }
    const now = Date.now();
    for (const result of results) {
      const { symbol, interval, pattern, divergence, candleCloseTime } = result;
      const maxAge = candleToleranceMs(interval);
      if (result.error || !Number.isFinite(candleCloseTime)
        || candleCloseTime > now || now - candleCloseTime > maxAge) continue;

      const patternKey = `pattern:${symbol}:${interval}`;
      const priorCandle = known[patternKey];
      const seenBefore = Object.prototype.hasOwnProperty.call(known, patternKey);
      if (typeof priorCandle === "number" && candleCloseTime <= priorCandle) continue;
      next[patternKey] = candleCloseTime;

      const lastClose = result.chart?.candles.at(-1)?.[4] ?? null;
      if (seenBefore && pattern?.breakoutCrossed) {
        const breakoutKey = `breakout:${symbol}:${interval}`;
        const prior = known[breakoutKey];
        const barMs = intervalMs(interval);
        const repeat = prior && prior.name === pattern.pattern && prior.bias === pattern.bias
          && Number.isFinite(prior.candleCloseTime) && barMs
          && candleCloseTime - prior.candleCloseTime <= BREAKOUT_COOLDOWN_BARS * barMs;
        if (!repeat) {
          next[breakoutKey] = { name: pattern.pattern, bias: pattern.bias, candleCloseTime };
          events.push({
            symbol, interval, kind: "breakout", name: pattern.pattern, bias: pattern.bias,
            score: pattern.score, entryPrice: lastClose, candleCloseTime,
          });
        }
      }

      if (!divergence?.pivotTimes?.every(Number.isFinite) || divergence.pivotTimes.length !== 2) continue;
      const divKey = `divergence:${symbol}:${interval}`;
      const priorDivergences = known[divKey];
      const pivotsByType = priorDivergences && typeof priorDivergences === "object" ? priorDivergences : {};
      const priorPivot = pivotsByType[divergence.type]?.[1];
      if (priorPivot != null && divergence.pivotTimes[1] <= priorPivot) continue;
      next[divKey] = { ...pivotsByType, [divergence.type]: divergence.pivotTimes };
      // The old state stored a type string. Seed its pivot on upgrade without
      // repeating an alert the old bot may have sent for this same divergence.
      if (seenBefore && priorDivergences !== divergence.type) {
        events.push({
          symbol, interval, kind: "divergence", name: divergence.type, bias: divergence.bias,
          entryPrice: lastClose, candleCloseTime,
        });
      }
    }
    return events;
  }

  // Trading Lab bridge, isolated from the scan proper: a paper-trading fault
  // must never cost the deploy its signal alerts.
  async _runBridge(screenerTransitions) {
    if (!this._bridge) return [];
    try {
      await this._bridge.markOpenPositions();
      return await this._bridge.handleTransitions(screenerTransitions);
    } catch (err) {
      console.error("[SignalBot] Trade bridge failed:", err.message);
      return [];
    }
  }

  _saveState(state) {
    this._stateCache.set(STATE_KEY, state, STATE_TTL_MS);
  }

  async _deliverPending(state) {
    if (!this._telegram?.configured) return;
    const now = Date.now();
    const deferredTargets = new Set();
    for (const delivery of state[DELIVERY_KEY]) {
      if (now - delivery.queuedAt >= DELIVERY_TTL_MS) {
        console.warn("[SignalBot] Expired an undelivered Telegram alert");
      } else if (deferredTargets.has(delivery.targetKey) || delivery.retryAt > now) {
        deferredTargets.add(delivery.targetKey);
        continue;
      } else {
        try {
          const sent = await this._telegram.sendAlertDelivery(delivery);
          if (!sent) console.warn("[SignalBot] Dropped an alert for a removed Telegram destination");
        } catch (err) {
          const status = err.telegramStatus;
          console.error(`[SignalBot] Telegram alert failed (${status || "transport error"})`);
          if (!status || status === 429 || status >= 500) {
            deferredTargets.add(delivery.targetKey);
            const retryAt = Date.now() + Math.max(0, err.retryAfterMs || 0);
            const pending = state[DELIVERY_KEY].map((entry) => (
              entry === delivery ? { ...entry, retryAt } : entry
            ));
            state = { ...state, [DELIVERY_KEY]: pending };
            this._saveState(state);
            continue;
          }
        }
      }
      state = { ...state, [DELIVERY_KEY]: state[DELIVERY_KEY].filter((entry) => entry !== delivery) };
      this._saveState(state);
    }
  }

  async runOnce() {
    if (this._running) return { screenerTransitions: [], patternEvents: [], tradeActions: [] }; // a slow cycle shouldn't stack another on top
    this._running = true;
    this._beginScan();
    const errors = [];
    try {
      const known = this._stateCache.get(STATE_KEY) || {};
      const next = { ...known };

      const screenerTransitions = await this._scanScreener(next, errors).catch((err) => {
        console.error("[SignalBot] Directional scan failed:", err.message);
        errors.push(`Directional Bias scan: ${err.message}`);
        return [];
      });
      const patternEvents = await this._scanPatterns(known, next, errors).catch((err) => {
        console.error("[SignalBot] Pattern scan failed:", err.message);
        errors.push(`Pattern scan: ${err.message}`);
        return [];
      });

      const queuedAt = Date.now();
      const queue = (messages) => this._telegram.alertDeliveries(messages).map((entry) => ({ ...entry, queuedAt }));
      const pending = (known[DELIVERY_KEY] || []).slice();
      const hasTelegram = this._telegram?.configured;
      if (hasTelegram && patternEvents.length) {
        pending.push(...queue(this._telegram.patternAlertMessages(patternEvents)));
      }
      const signalDeliveries = (tradeActions) => hasTelegram && screenerTransitions.length
        ? queue(this._telegram.signalAlertMessages(screenerTransitions, tradeActions))
        : [];

      // Commit the market state and the new alerts together before sending them
      // or acting on a Directional Bias transition in the Trading Lab.
      let state = { ...next, [DELIVERY_KEY]: [...pending, ...signalDeliveries([])] };
      this._saveState(state);
      if (this._tracker) {
        const detectedAt = new Date(queuedAt).toISOString();
        for (const { symbol, interval, kind, name, bias, entryPrice, candleCloseTime } of patternEvents) {
          if (entryPrice != null) {
            this._tracker.log({
              symbol, interval, kind: kind === "breakout" ? "pattern" : kind, name, bias, entryPrice, detectedAt, candleCloseTime,
            });
          }
        }
      }
      const tradeActions = await this._runBridge(screenerTransitions);
      if (hasTelegram && tradeActions.length && screenerTransitions.length) {
        state = { ...state, [DELIVERY_KEY]: [...pending, ...signalDeliveries(tradeActions)] };
        this._saveState(state);
      }
      await this._deliverPending(state);
      if (this._tracker) {
        await this._tracker.resolveDue().catch((err) => console.error("[SignalBot] resolveDue failed:", err.message));
      }

      await this._finishScan(errors).catch((err) => console.error("[SignalBot] Heartbeat failed:", err.message));
      return { screenerTransitions, patternEvents, tradeActions };
    } finally {
      this._running = false;
      // A scan that threw is not a finished scan: clear the in-progress mark
      // so it reads as overdue, not as running forever.
      this._scanStartedAt = null;
    }
  }
}

module.exports = { SignalBotService, BREAKOUT_COOLDOWN_BARS, HEARTBEAT_KEY, staleAfterMs };
