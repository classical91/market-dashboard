const express = require("express");
const path = require("path");
const crypto = require("crypto");

// Binance's public-data mirror (see pattern-scanner.js for why this domain,
// not api.binance.com) has a lightweight ticker endpoint just for the
// current price — cheaper than pulling klines when all the tracker needs is
// "what's it worth now" to resolve a pending pattern/divergence entry.
async function fetchBinancePrice(symbol) {
  const res = await fetch(`https://data-api.binance.vision/api/v3/ticker/price?symbol=${encodeURIComponent(symbol)}`, {
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Binance ticker HTTP ${res.status} for ${symbol}`);
  const data = await res.json();
  return Number(data.price);
}

// Timestamped klines for the tracker: it resolves each call at its exact
// horizon (and measures excursion inside the window) instead of trusting
// whatever the price is when the resolver happens to run.
async function fetchBinanceCandles({ symbol, interval, startTime, endTime, limit }) {
  const params = new URLSearchParams({ symbol, interval, startTime: String(startTime), endTime: String(endTime), limit: String(limit || 500) });
  const res = await fetch(`https://data-api.binance.vision/api/v3/klines?${params}`, {
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Binance klines HTTP ${res.status} for ${symbol}`);
  return res.json();
}

function matchesSecret(provided, expected) {
  const providedBuffer = Buffer.from(String(provided || ""));
  const expectedBuffer = Buffer.from(String(expected || ""));
  if (!expectedBuffer.length || providedBuffer.length !== expectedBuffer.length) return false;
  return crypto.timingSafeEqual(providedBuffer, expectedBuffer);
}

const { config } = require("./config/env");
const { createAIAnalysisRouter } = require("./routes/ai-analysis");
const { createDecisionRouter } = require("./routes/decision");
const { createLayoutAnalysisRouter } = require("./routes/layout-analysis");
const { createPatternScannerRouter } = require("./routes/pattern-scanner");
const { createSignalScreenerRouter } = require("./routes/signal-screener");
const { createDirectionalBiasRouter } = require("./routes/directional-bias");
const { createLocalExtremesRouter } = require("./routes/local-extremes");
const { createGannRouter } = require("./routes/gann");
const { createOpenInterestRouter } = require("./routes/open-interest");
const { createCrossMarketOiRouter } = require("./routes/cross-market-oi");
const { createKucoinLiveTradesRouter } = require("./routes/kucoin-live-trades");
const { createScreenerSettingsRouter } = require("./routes/screener-settings");
const { createRsiMatrixRouter } = require("./routes/rsi-matrix");
const { createMarketMatrixRouter } = require("./routes/market-matrix");
const { createStrategyEngineRouter } = require("./routes/strategy-engine");
const { createTradingLabRouter } = require("./routes/trading-lab");
const { createWatchlistRouter } = require("./routes/watchlist");
const { createOverviewNotesRouter } = require("./routes/overview-notes");
const { createPotentialBuysRouter, isPotentialBuysUpload } = require("./routes/potential-buys");
const { createTradeContextRouter } = require("./routes/trade-context");
const { createBotCommandsRouter } = require("./routes/bot-commands");
const { createPatternTrackerRouter } = require("./routes/pattern-tracker");
const { createLiveScannerRouter } = require("./routes/live-scanner");
const { createHealthRouter } = require("./routes/health");
const { createOnchainRouter } = require("./routes/onchain");
const { createOverviewRouter } = require("./routes/overview");
const { createMarketSessionRouter } = require("./routes/market-session");
const { createMacroCalendarRouter } = require("./routes/macro-calendar");
const { createBroadcastLedgerRouter } = require("./routes/broadcast-ledger");
const { createReporterRouter } = require("./routes/reporter");
const { createReporterNewsLogRouter } = require("./routes/reporter-news-log");
const { createPhoneBriefingsRouter } = require("./routes/phone-briefings");
const { NewsBatchRequestStore, NewsBatchRequestService } = require("./services/news-batch-requests");
const { createNewsBatchRequestsRouter } = require("./routes/news-batch-requests");
const { createDailyTopNewsRouter } = require("./routes/daily-top-news");
const { createDeskTelegramRouter } = require("./routes/desk-telegram");
const { createBriefingAiRouter } = require("./routes/briefing-ai");
const { createAiProviders } = require("./services/ai-providers");
const { BriefingAiSettingsStore } = require("./services/briefing-ai-settings");
const { FarmbotTop10Service } = require("./services/farmbot-top10");
const { FarmbotTop10Store } = require("./services/farmbot-top10-store");
const { Top10RunStore } = require("./services/top10-runs");
const { Top10XDraftStore } = require("./services/top10-x-drafts");
const OpenAI = require("openai");
const { createFarmclawHandoffRouter } = require("./routes/farmclaw-handoffs");
const { createFarmclawNewsPreviewsRouter } = require("./routes/farmclaw-news-previews");
const { createFarmbotXLinksRouter } = require("./routes/farmbot-x-links");
const { createNewsroomRouter } = require("./routes/newsroom");
const { createTelegramRouter } = require("./routes/telegram");
const { createYoutubeRouter } = require("./routes/youtube");
const { createXFeedRouter } = require("./routes/x-feed");
const { createPublicFeedsRouter } = require("./routes/public-feeds");
const { createYoutubePlaybackRouter, createPublicPlaybackRouter } = require("./routes/youtube-playback");
const { resolveYoutubeChannels } = require("./config/youtube-channels");
const { XAccountRegistry } = require("./services/x-account-registry");
const { XTemplateRegistry } = require("./services/x-template-registry");
const { XBroadcastChannelStore } = require("./services/x-broadcast-channel-store");
const { TOP_TOKENS } = require("./config/market-symbols");
const { AIAnalysisService } = require("./services/ai-analysis");
const { DecisionEngineService } = require("./services/decision-engine");
const { TradeJournalService } = require("./services/trade-journal");
const { DEFAULT_ARCHIVED_TRIALS } = require("./services/trading/profiles");
const { TradingLabService } = require("./services/trading/trading-lab");
const { BacktestService } = require("./services/trading/backtest");
const { LayoutAnalysisService } = require("./services/layout-analysis");
const { LayoutCaptureService } = require("./services/layout-capture");
const { PatternScannerService } = require("./services/pattern-scanner");
const { SignalScreenerService } = require("./services/signal-screener");
const { GannService } = require("./services/gann/service");
const { OpenInterestService } = require("./services/open-interest/service");
const { createProviders: createOpenInterestProviders } = require("./services/open-interest/providers");
const { CrossMarketOiService } = require("./services/cross-market-oi/service");
const { KucoinLiveTradesService } = require("./services/kucoin-live-trades/service");
const { KucoinInstrumentRegistry } = require("./services/kucoin-live-trades/instruments");
const { CftcCotProvider } = require("./services/cross-market-oi/cftc-provider");
const { DatabentoDailyOiProvider } = require("./services/cross-market-oi/databento-provider");
const { ScreenerSettingsService } = require("./services/screener-settings");
const { RsiMatrixSettingsService } = require("./services/rsi-matrix-settings");
const { RsiMatrixService } = require("./services/rsi-matrix/service");
const { MarketMatrixService } = require("./services/market-matrix");
const { createProviders: createRsiMatrixProviders, createVerifier: createRsiMatrixVerifier } = require("./services/rsi-matrix/providers");
const { UsdtDominanceService } = require("./services/usdt-dominance");
const { StrategyEngineService } = require("./services/strategy-engine");
const { SignalBotService } = require("./services/signal-bot");
const { SignalTradeBridge } = require("./services/trading/signal-bridge");
const { SignalActionStore } = require("./services/trading/signal-action-store");
const { ExperimentStore } = require("./services/trading/experiment-store");
const { ResearchQueue } = require("./services/trading/research-queue");
const { LiveScannerService } = require("./services/trading/live-scanner");
const { LiveResearchService } = require("./services/trading/live-research-runner");
const { WatchlistService } = require("./services/watchlist");
const { OverviewNotesService } = require("./services/overview-notes");
const { PotentialBuysStore } = require("./services/potential-buys");
const { TradeContextService } = require("./services/trade-context");
const { TradeObservationStore } = require("./services/trade-observations");
const { BotCommandsService } = require("./services/bot-commands");
const { PatternTrackerService } = require("./services/pattern-tracker");
const { MemoryCache } = require("./services/cache");
const { PersistentReporterCache } = require("./services/persistent-cache");
const { CovalentService } = require("./services/covalent");
const { DefiLlamaService } = require("./services/defillama");
const { EtherscanService } = require("./services/etherscan");
const { MarketDataService } = require("./services/market-data");
const { OnchainService } = require("./services/onchain");
const { OnchainIntelligenceService } = require("./services/onchain-intelligence/service");
const { DefiLlamaOnchainProvider } = require("./services/onchain-intelligence/defillama-provider");
const { OverviewService } = require("./services/overview");
const { BroadcastIngestService } = require("./services/broadcast-ingest");
const { BroadcastLedgerStore } = require("./services/broadcast-ledger");
const { BroadcastLedgerNotificationService } = require("./services/broadcast-ledger-notifications");
const { ReporterService } = require("./services/reporter");
const { MasterNewsService, MasterNewsStore, parseWeights } = require("./services/master-news");
const { ReporterNewsLogStore } = require("./services/reporter-news-log");
const { PhoneBriefingStore, NEWS_DESK_KEYS: PHONE_BRIEFING_DESKS } = require("./services/phone-briefings");
const { FarmclawHandoffStore } = require("./services/farmclaw-handoffs");
const { FarmclawPusher } = require("./services/farmclaw-pusher");
const { createOpenclawHookDeliverer } = require("./services/farmclaw-openclaw");
const { NewsroomCycleStore } = require("./services/newsroom-cycles");
const { NewsroomService } = require("./services/newsroom");
const { createAgentRoutePreflight } = require("./services/newsroom-agent-preflight");
const { TelegramService } = require("./services/telegram");
const { YouTubeIntelligenceService } = require("./services/youtube");
const { YoutubeChannelRegistry } = require("./services/youtube-channel-registry");
const { YoutubeSummaryService } = require("./services/youtube-summary");
const { PublicFeedSummarizer } = require("./services/public-feed-summarizer");
const { YoutubePlaybackStore } = require("./services/youtube-playback");
const { XFeedService } = require("./services/x-feed");
const { XFollowingService } = require("./services/x-following");
const { resolveDataDir } = require("./utils/data-dir");
const { createRequireAdmin } = require("./middleware/admin-auth");
const { createRequireLedgerKey } = require("./middleware/ledger-auth");
const { createRequireApproverKey } = require("./middleware/approver-auth");
const { createSiteAuth } = require("./middleware/site-auth");

// Only the four news desks have a /briefings/<desk> page; the analytics
// reports are read on Overview v2.
const PHONE_BRIEFING_PAGES = new Set(PHONE_BRIEFING_DESKS);

/**
 * The FarmClaw button's direct push to the FarmClaw OpenClaw agent. Disabled
 * (handoffs only queue) when the gateway hook isn't configured; a half or
 * invalid configuration is logged rather than taking the app down.
 */
function createFarmclawPusher(store, settings) {
  if (!settings.hooksUrl && !settings.hookToken) return new FarmclawPusher({ store, deliver: null });
  try {
    const deliver = createOpenclawHookDeliverer({
      url: settings.hooksUrl,
      token: settings.hookToken,
      agentId: settings.agentId,
      channel: settings.channel || undefined,
      to: settings.to || undefined,
      accountId: settings.accountId || undefined,
      timeoutMs: settings.timeoutMs,
    });
    return new FarmclawPusher({ store, deliver, agentId: settings.agentId });
  } catch (err) {
    console.error(`[FarmclawPusher] Not started: ${err.message}`);
    return new FarmclawPusher({ store, deliver: null });
  }
}

function createApp() {
  const app = express();
  const cache = new MemoryCache();
  const dataDir = resolveDataDir();
  const reporterCache = new PersistentReporterCache(path.join(dataDir, "reporter-cache.json"));
  const xFeedCache = new PersistentReporterCache(path.join(dataDir, "x-feed-cache.json"));
  const aiAnalysisCache = new PersistentReporterCache(path.join(dataDir, "ai-analysis-cache.json"));
  const layoutAnalysisCache = new PersistentReporterCache(path.join(dataDir, "layout-analysis-cache.json"));
  // Resolved YouTube channel IDs are persisted so the keyless RSS fallback
  // still has an ID to work with after a restart.
  const youtubeIdCache = new PersistentReporterCache(path.join(dataDir, "youtube-channel-ids.json"));
  const defillamaService = new DefiLlamaService(config.defillama);
  const etherscanService = new EtherscanService(config.etherscan);
  const covalentService = new CovalentService(config.covalent);
  const onchainService = new OnchainService({
    cache,
    config: config.onchain,
    defillamaService,
    etherscanService,
    covalentService,
  });
  const onchainIntelligenceService = new OnchainIntelligenceService({
    provider: new DefiLlamaOnchainProvider(config.onchainIntelligence),
    cache,
    store: new PersistentReporterCache(path.join(dataDir, "onchain-intelligence.json")),
    cacheTtlMs: config.onchainIntelligence.cacheTtlMs,
    staleAfterMs: config.onchainIntelligence.staleAfterMs,
  });
  const telegramService = new TelegramService(config.telegram);
  // The ledger/Shortcut news route is deliberately isolated from the shared
  // dashboard sender. Only ShareClaw97's dedicated credentials can send news.
  const newsTelegramService = new TelegramService(config.newsTelegram);
  const broadcastLedgerNotificationService = new BroadcastLedgerNotificationService({
    telegramService: new TelegramService({
      ...config.newsTelegram,
      chatIds: config.broadcastLedger.notificationTargets,
    }),
  });
  // Shared source of truth for every completed broadcast, across the
  // dashboard, the iOS/GPT shortcut, ShareBot67 and manual posting. Lives
  // here rather than behind the OpenClaw gateway precisely so it stays
  // readable when that gateway is down.
  const broadcastLedgerStore = new BroadcastLedgerStore({ dataDir });
  // Canonical log of every verified news candidate and what became of it
  // (approved, FarmBot-queued, posted). Separate from the broadcast ledger:
  // logging an item here never implies it was sent.
  const reporterNewsLogStore = new ReporterNewsLogStore({ dataDir });
  const phoneBriefingStore = new PhoneBriefingStore({ dataDir });
  // X posts queued for the FarmClaw agent, which pulls and acknowledges them.
  const farmclawHandoffStore = new FarmclawHandoffStore({ dataDir });
  const farmclawPusher = createFarmclawPusher(farmclawHandoffStore, config.farmclawOpenclaw);
  // Watches the same channels the bot posts to and records what it sees, so a
  // story reaches the ledger even when the path that sent it never reported.
  // Constructed always, started only by server.js, and a no-op that logs when
  // BROADCAST_LEDGER_INGEST_ENABLED is not "true".
  const broadcastIngestService = new BroadcastIngestService({
    telegramService,
    broadcastLedgerStore,
    stateCache: new PersistentReporterCache(path.join(dataDir, "broadcast-ingest-state.json")),
    enabled: config.broadcastLedger.ingestEnabled,
    intervalMs: config.broadcastLedger.ingestIntervalMs,
    watchTargets: config.broadcastLedger.watchTargets,
  });
  // ChatGPT, Claude or Grok per desk: Settings → Reporter → Briefing AI.
  const aiProviders = createAiProviders({
    env: { ...process.env, OPENAI_API_KEY: config.reporter.apiKey, REPORTER_MODEL: config.reporter.model },
  });
  const briefingAiSettings = new BriefingAiSettingsStore({ dataDir });
  const reporterService = new ReporterService({
    cache: reporterCache,
    apiKey: config.reporter.apiKey,
    model: config.reporter.model,
    dataDir,
    providers: aiProviders,
    aiSettings: briefingAiSettings,
    pricing: config.reporter.pricing,
    dailyGenerationLimit: config.reporter.dailyGenerationLimit,
    dailyBudgetUsd: config.reporter.dailyBudgetUsd,
  });
  // Cross-desk Top 5/Top 10, ranked deterministically from the saved desk
  // reports. No AI call; the snapshot is stored so every reader sees one ranking.
  const masterNewsService = new MasterNewsService({
    reporterService,
    store: new MasterNewsStore({ dataDir }),
    weights: parseWeights(config.masterNews.weights),
  });
  // Today's Top 10 exists only for a day someone hit Run on (all three desks done).
  const top10RunStore = new Top10RunStore({ dataDir });
  // Merges Today's Top 10 into one FarmBot news batch for human approval.
  const farmbotTop10 = new FarmbotTop10Service({
    briefingStore: phoneBriefingStore,
    reporterService,
    slipStore: new FarmbotTop10Store({ dataDir }),
    runStore: top10RunStore,
    // FarmBot writes engagement X drafts with its Grok settings; reviewed in News Reporter.
    xDraftStore: new Top10XDraftStore({ dataDir }),
    newsLogStore: reporterNewsLogStore,
    openai: config.reporter.apiKey ? new OpenAI({ apiKey: config.reporter.apiKey }) : null,
    model: config.reporter.model,
  });
  // One durable record per scheduled newsroom run, linking the reporter's
  // generation log to the broadcast ledger's receipts. Storage is the same
  // locked/atomic JSON the other stores use — the reporter has no database
  // layer, and introducing one here would buy nothing this pattern doesn't
  // already give.
  const newsroomCycleStore = new NewsroomCycleStore({ dataDir, cap: config.newsroom.historyCap });
  const newsroomService = new NewsroomService({
    cycleStore: newsroomCycleStore,
    reporterService,
    masterNewsService,
    // News digests go through the same sender the Daily Reporter broadcast
    // route uses, so both paths land in the same locked topics.
    telegramService,
    broadcastLedgerStore,
    sections: config.newsroom.sections,
    expectedRunTimesUtc: config.newsroom.expectedRunTimesUtc,
    allowPartialDelivery: config.newsroom.allowPartialDelivery,
    // Null unless NEWSROOM_AGENT_PREFLIGHT_URL is set, in which case the
    // preflight stops reporting the ShareBot/OpenClaw route as unverified and
    // starts actually checking it — read-only, before anything is spent.
    externalPreflight: createAgentRoutePreflight(config.newsroom.agentPreflight),
  });
  const marketDataService = new MarketDataService({
    snapshotCache: new PersistentReporterCache(path.join(dataDir, "market-data-snapshots.json")),
  });
  const overviewService = new OverviewService({
    marketDataService,
    onchainService,
    cache,
    cacheTtlMs: Number(process.env.OVERVIEW_CACHE_MS) || 60_000,
  });
  // The tracked channel list is editable at runtime and persisted next to the
  // feed cache, so add/delete survives a redeploy. The static config in
  // src/config/youtube-channels.js is now only the first-boot seed.
  //
  // No `categorySeed` is passed: a first boot gets exactly the categories its
  // seeded channels are filed under, and nothing else. Seeding from the theme
  // catalogue used to turn every section a theme names — Archaeology, AI Labs,
  // Apple & iOS — into a YouTube category holding no channels, which made the
  // filter read as a list of things to fix rather than a list of what is
  // tracked. Themes and YouTube categories are independent now.
  const youtubeChannelRegistry = new YoutubeChannelRegistry({
    dataDir,
    seed: resolveYoutubeChannels(config.youtube.channelIds),
  });
  youtubeChannelRegistry.ensureSeeded();
  const youtubeChannels = youtubeChannelRegistry.list();
  const youtubeSummaryService = new YoutubeSummaryService({
    ...config.youtube.summary,
    cache: new PersistentReporterCache(path.join(dataDir, "youtube-summaries.json")),
  });
  const youtubeService = new YouTubeIntelligenceService({
    cache,
    idCache: youtubeIdCache,
    apiKey: config.youtube.apiKey,
    channels: youtubeChannels,
    ttls: config.youtube.ttls,
    maxVideosPerChannel: config.youtube.maxVideosPerChannel,
    requestTimeoutMs: config.youtube.requestTimeoutMs,
    dailyBudget: config.youtube.dailyBudget,
    liveReserve: config.youtube.liveReserve,
    quotaCooldownMs: config.youtube.quotaCooldownMs,
    liveSearchEnabled: config.youtube.liveSearchEnabled,
  });
  const xFeedService = new XFeedService({ cache: xFeedCache });
  const xFollowingService = new XFollowingService();
  // The tracked-account list is editable at runtime and persisted next to the
  // feed cache, so add/delete survives a redeploy. The static config in
  // src/config/x-accounts.js is now only the first-boot seed.
  const xAccountRegistry = new XAccountRegistry({ dataDir, cache: xFeedCache });
  xAccountRegistry.ensureSeeded();
  const xTemplateRegistry = new XTemplateRegistry({
    dataDir,
    seedAccounts: () => xAccountRegistry.list(),
  });
  xTemplateRegistry.ensureSeeded();
  const xBroadcastChannelStore = new XBroadcastChannelStore({
    dataDir,
    envChannels: config.xBroadcast.channels,
  });
  xAccountRegistry.setMembershipHooks({
    // An account added while a theme is selected joins that theme. Adding it
    // to the default one regardless was the reason a handle added from, say,
    // the Conspiracy filter never appeared in it.
    onAdd: (account, options) =>
      (options && options.templateId
        ? xTemplateRegistry.addHandleToTemplate(options.templateId, account.handle)
        : xTemplateRegistry.addHandleToDefault(account.handle)),
    onRemove: (account) => xTemplateRegistry.removeHandle(account.handle),
  });
  const aiAnalysisScreenshotsDir = path.join(dataDir, "ai-analysis-screenshots");
  const layoutScreenshotsDir = path.join(dataDir, "layout-screenshots");
  const layoutCaptureService = new LayoutCaptureService({ timeoutMs: config.layoutAnalysis.timeoutMs });
  const aiAnalysisService = new AIAnalysisService({
    cache: aiAnalysisCache,
    dataDir,
    openaiApiKey: config.aiAnalysis.openaiApiKey,
    model: config.aiAnalysis.model,
    presets: config.aiAnalysis.presets,
    captureService: layoutCaptureService,
    screenshotDir: aiAnalysisScreenshotsDir,
    screenshotUrlPrefix: "/ai-analysis-screenshots",
  });
  const layoutAnalysisService = new LayoutAnalysisService({
    cache: layoutAnalysisCache,
    dataDir,
    openaiApiKey: config.aiAnalysis.openaiApiKey,
    model: config.aiAnalysis.model,
    layouts: config.layoutAnalysis.layouts,
    captureService: layoutCaptureService,
    screenshotDir: layoutScreenshotsDir,
    screenshotUrlPrefix: "/layout-screenshots",
  });
  // Which tokens each screener scans, editable from the Settings page and
  // persisted under DATA_DIR. TOP_TOKENS stays the default catalog the store
  // seeds itself from on first boot (and restores on a reset), so behaviour
  // out of the box is exactly what it was when the routes read that list
  // directly — but it is no longer the active configuration.
  const screenerSettingsService = new ScreenerSettingsService({ dataDir });
  screenerSettingsService.ensureSeeded();
  const patternScannerService = new PatternScannerService({ cache, tokens: TOP_TOKENS });
  const signalScreenerService = new SignalScreenerService({ cache });
  // Open Interest Intelligence. Its universe is the "openInterest" screener
  // in the settings store; price and confluence come from the screener engine
  // above rather than a second candle fetcher.
  const openInterestService = new OpenInterestService({
    providers: createOpenInterestProviders(config.openInterest.providers, {
      timeoutMs: config.openInterest.requestTimeoutMs,
    }),
    signalScreenerService,
    screenerSettingsService,
    cache,
    cacheTtlMs: config.openInterest.cacheTtlMs,
    staleAfterMs: config.openInterest.staleAfterMs,
    venueCooldownMs: config.openInterest.venueCooldownMs,
  });
  // Cross-Market Open Interest: weekly CFTC futures data. The last good
  // report is kept on disk, so a CFTC outage or a restart still shows the
  // most recent week, marked as cached.
  const crossMarketOiService = new CrossMarketOiService({
    provider: new CftcCotProvider({
      baseUrl: config.crossMarketOi.baseUrl,
      appToken: config.crossMarketOi.appToken,
      timeoutMs: config.crossMarketOi.requestTimeoutMs,
    }),
    cache,
    store: new PersistentReporterCache(path.join(dataDir, "cross-market-oi.json")),
    cacheTtlMs: config.crossMarketOi.cacheTtlMs,
    staleAfterDays: config.crossMarketOi.staleAfterDays,
    dailyProvider: new DatabentoDailyOiProvider({
      apiKey: config.crossMarketOi.databentoApiKey,
      baseUrl: config.crossMarketOi.databentoBaseUrl,
    }),
    dailyStaleAfterDays: config.crossMarketOi.dailyStaleAfterDays,
  });
  const usdtDominanceService = new UsdtDominanceService({ marketDataService, dataDir });
  // Multi-Timeframe RSI Matrix. Its instrument registry is its own store, not
  // the Binance-only token universe above: the matrix mixes indices, futures,
  // dominance series and stablecoins across venues. Binance spot candles
  // still come through the screener engine's getCandles() and its cache.
  const rsiMatrixProviders = createRsiMatrixProviders({ signalScreenerService, marketDataService, dataDir });
  const rsiMatrixSettingsService = new RsiMatrixSettingsService({
    dataDir,
    verifyInstrument: createRsiMatrixVerifier(rsiMatrixProviders),
  });
  rsiMatrixSettingsService.ensureSeeded();
  const rsiMatrixService = new RsiMatrixService({
    settingsService: rsiMatrixSettingsService,
    providers: rsiMatrixProviders,
    cache,
  });
  const strategyEngineService = new StrategyEngineService({ signalScreenerService });
  // The Market Matrix charts reuse the RSI Matrix's dominance sampler (one
  // sampler, one history file) and the screener's Binance klines.
  const marketMatrixService = new MarketMatrixService({
    signalScreenerService,
    dominanceProvider: rsiMatrixProviders.dominance,
    cache,
  });
  const watchlistService = new WatchlistService({ dataDir });
  const overviewNotesService = new OverviewNotesService({ dataDir });
  // Screenshots of stocks/tokens worth a closer look, kept until deleted.
  const potentialBuysStore = new PotentialBuysStore({ dataDir, urlPrefix: "/potential-buys-images" });
  // Active Trades' screenshot notes: the same store and ticker folders, kept
  // in their own folder so they never mix with Potential Buys.
  const activeTradeShotsStore = new PotentialBuysStore({
    dataDir,
    name: "active-trade-shots",
    title: "Active Trades notes",
    urlPrefix: "/active-trade-shots-images",
    // Trade notes are a personal trading journal: full write-ups (often a
    // pasted ChatGPT analysis), not a Potential Buys caption.
    maxLabelChars: 20000,
    // Each note can record how its trade ended (TP / SL / liquidated).
    outcomes: true,
    // …and the chart timeframe it was read on (4H, 1D), shown by its ticker.
    timeframes: true,
  });
  // Pure aggregation over the engines above — it owns no indicator maths and
  // asks both scanners per tracked symbol rather than for the full universe.
  const tradeContextService = new TradeContextService({
    watchlistService,
    signalScreenerService,
    patternScannerService,
    openInterestService,
    rsiMatrixService,
    observationStore: new TradeObservationStore({ dataDir }),
    marketDataService,
    cache,
  });
  const botCommandsService = new BotCommandsService({ dataDir });
  const patternTrackerService = new PatternTrackerService({ dataDir, fetchCandles: fetchBinanceCandles, fetchPrice: fetchBinancePrice });
  const signalActionStore = new SignalActionStore({ dataDir });
  // Research history. Deliberately its own store under <dataDir>/research, so
  // resetting a paper book can never disturb the record of what was tested.
  const experimentStore = new ExperimentStore({ dataDir });
  // Stage one of the research workflow: candidates worth backtesting, kept
  // beside the experiment log they eventually link to.
  const researchQueue = new ResearchQueue({ dataDir });
  const decisionEngineService = new DecisionEngineService({
    marketDataService,
    signalScreenerService,
    cache,
    cacheTtlMs: Number(process.env.DECISION_CACHE_MS) || 120_000,
  });
  const tradeJournalService = new TradeJournalService({ dataDir });
  // Trading Lab: the paper-execution, risk-sizing and historical-edge layer
  // ported from TraderClaw. It reuses the same Binance ticker the pattern
  // tracker resolves entries with, so marks and paper fills agree on price.
  const tradingLabService = new TradingLabService({
    archivedTrials: DEFAULT_ARCHIVED_TRIALS,
    dataDir,
    priceFeed: fetchBinancePrice,
    decisionEngineService,
    // The regime engine reads the screener's cached klines rather than fetching
    // its own, same as the backtester.
    signalScreenerService,
  });
  // Backtests replay the same paper-trading engine over historical candles, so
  // a backtest and a forward paper run agree by construction. It reuses the
  // screener's cached klines rather than fetching its own.
  const { SolanaObserver } = require("./services/trading/solana-observer");
  tradingLabService.solana = new SolanaObserver({
    dataDir, paused: () => tradingLabService.archive.ids.has("trial-6"),
  });
  app.locals.solanaObserver = tradingLabService.solana;
  const backtestService = new BacktestService({ signalScreenerService, experimentStore, dataDir });
  // Signal transitions are the replacement for the TradingView alert webhooks:
  // the bot already detects FLAT -> LONG/SHORT on closed candles, on a timer,
  // without a subscription. The bridge scores those through the Trading Lab —
  // log-only until SIGNAL_BOT_PAPER_TRADE_ENABLED=true.
  const signalTradeBridge = new SignalTradeBridge({
    tradingLabService,
    signalScreenerService,
    signalActionStore,
    paperTradeEnabled: config.signalBot.paperTradeEnabled,
    autoMarkEnabled: config.signalBot.autoMarkEnabled,
    book: config.signalBot.book,
  });
  const signalBotService = new SignalBotService({
    signalScreenerService,
    patternScannerService,
    patternTrackerService,
    // The bot is the Directional Bias and Pattern Scanner screeners on a
    // timer, so it watches the same universes those pages show. Without this
    // an operator who unchecked a token would keep receiving Telegram alerts
    // for a row the dashboard no longer displays.
    screenerSettingsService,
    telegramService,
    tradeBridge: signalTradeBridge,
    stateCache: new PersistentReporterCache(path.join(dataDir, "signal-bot-state.json"), { strictWrites: true }),
    intervalMs: config.signalBot.intervalMs,
    timeframes: config.signalBot.timeframes,
    minChecks: config.signalBot.minChecks,
    healthAlerts: config.signalBot.healthAlerts,
  });

  // Native live scanner: its own Bitget candle feed and strategy on a 60s
  // loop, feeding the same Trading Lab paper pipeline as the signal bridge.
  // Constructed even when disabled so /api/live-scanner/status can report the
  // configuration — but a broken config only fails the boot when someone has
  // explicitly asked for the scanner, rather than taking the dashboard down
  // over an unused variable.
  let liveScannerService = null;
  try {
    liveScannerService = new LiveScannerService({
      tradingLabService,
      signalActionStore,
      stateCache: new PersistentReporterCache(path.join(dataDir, "live-scanner-state.json")),
      enabled: config.liveScanner.enabled,
      paperTradeEnabled: config.liveScanner.paperTradeEnabled,
      symbol: config.liveScanner.symbol,
      timeframe: config.liveScanner.timeframe,
      strategy: config.liveScanner.strategy,
      intervalMs: config.liveScanner.intervalMs,
      contextInterval: config.liveScanner.contextInterval,
      book: config.liveScanner.book,
    });
  } catch (err) {
    if (config.liveScanner.enabled) throw err;
    console.warn(`[LiveScanner] Not configured: ${err.message}`);
  }

  const liveResearchService = new LiveResearchService({
    tradingLabService,
    candleSource: signalScreenerService,
    stateCache: new PersistentReporterCache(path.join(dataDir, "live-research-state.json")),
    enabled: config.liveResearch.enabled,
    symbols: config.liveResearch.symbols,
    timeframes: config.liveResearch.timeframes,
    symbol: config.liveResearch.symbol,
    timeframe: config.liveResearch.timeframe,
    intervalMs: config.liveResearch.intervalMs,
    reservedStrategyIds:
      liveScannerService?.enabled && liveScannerService.paperTradeEnabled
        ? [liveScannerService.strategy]
        : [],
  });
  tradingLabService.attachLiveResearchService(liveResearchService);

  const requireAdmin = createRequireAdmin({ adminKey: config.admin.apiKey });
  const requireXAdmin = createRequireAdmin({
    adminKey: config.admin.apiKey,
    allowOwnerSession: true,
  });
  const requireLedgerKey = createRequireLedgerKey({
    ledgerKey: config.broadcastLedger.apiKey,
    adminKey: config.admin.apiKey,
  });
  const approverKeys = {
    approverKey: config.reporterNews.approverKey,
    ledgerKey: config.broadcastLedger.apiKey,
    adminKey: config.admin.apiKey,
  };
  const requireApproverKey = createRequireApproverKey(approverKeys);
  const siteAuth = createSiteAuth({
    adminKey: config.admin.apiKey,
    ledgerKey: config.broadcastLedger.apiKey,
    approverKeys,
    tradingReadKey: config.access.tradingReadKey,
    sitePassword: config.access.sitePassword,
    alphaAccessCode: config.access.alphaAccessCode,
  });

  app.disable("x-powered-by");
  const jsonBody = express.json({ limit: "2mb" });
  // The phone's Potential Buys upload parses its own (bigger) JSON body once
  // its key is checked; see UPLOAD_JSON_LIMIT in routes/potential-buys.js.
  app.use((req, res, next) => (isPotentialBuysUpload(req) ? next() : jsonBody(req, res, next)));
  app.use(express.urlencoded({ extended: false }));
  app.get("/login", siteAuth.loginPage);
  app.post("/auth/login", siteAuth.login);
  app.post("/auth/logout", siteAuth.logout);
  app.get("/api/auth/session", (req, res) => {
    const session = siteAuth.sessionFromRequest(req);
    res.setHeader("Cache-Control", "no-store");
    res.json({
      enabled: siteAuth.enabled,
      authenticated: Boolean(session),
      role: session ? session.role : null,
      identifier: null,
    });
  });
  app.post("/api/alpha-team/access", (req, res) => {
    const accessCode = config.access.alphaAccessCode;
    const session = siteAuth.sessionFromRequest(req);
    if (session && (session.role === "owner" || session.role === "alpha")) {
      res.json({ ok: true, configured: Boolean(accessCode), session: session.role });
      return;
    }
    if (!accessCode) {
      res.json({ ok: true, configured: false });
      return;
    }

    if (!matchesSecret(req.body && req.body.code, accessCode)) {
      res.status(401).json({ error: "Invalid access code" });
      return;
    }

    siteAuth.setSessionCookie(res, req, "alpha");
    res.json({ ok: true, configured: true });
  });
  app.use(siteAuth.requireAccess);
  // Short shortcut link: Crypto Hub with the Bitcoin Research dropdown open.
  app.get(["/btc-research", "/bitcoin-research"], (req, res) => {
    res.redirect(302, "/crypto.html#crypto-research");
  });
  app.get(["/earthwatch", "/earthwatch.html"], (req, res) => {
    res.redirect(302, "https://earth-watch-production-e3c6.up.railway.app/");
  });
  // Overview v2 is the default page. Registered before express.static so "/"
  // doesn't fall through to public/index.html. The v2 URLs stay as aliases:
  // older releases permanently redirected the .html one to /, which browsers
  // may still have cached (and / is v2 now, so that cached hop still lands).
  app.get(["/", "/overview-v2", "/overview-v2.html"], (req, res) => {
    res.sendFile(path.join(__dirname, "..", "public", "overview-v2.html"));
  });
  // The original Overview keeps a clean URL alongside /index.html.
  // Every YouTube Intelligence category has its own page: /youtube/<category>.
  // It is the same page locked to one category (youtube-v2.js reads the path),
  // so the feed, player and queue behave exactly as on the main page.
  app.get(["/youtube", "/youtube/", "/youtube/:category"], (req, res) => {
    res.sendFile(path.join(__dirname, "..", "public", "youtube-v2.html"));
  });

  app.get(["/overview-v1", "/overview-v1.html"], (req, res) => {
    res.sendFile(path.join(__dirname, "..", "public", "index.html"));
  });
  app.get("/overview-hybrid.html", (req, res) => {
    res.redirect(301, "/");
  });
  // The Signal Screener's two tabs are now two pages. Every old link — the
  // Telegram alerts already sent, a bookmarked ?view=alpha review link, the
  // footers on other pages — lands on the directional half it named, with its
  // query string intact so an alpha review link stays an alpha review link.
  app.get(["/signal-screener", "/signal-screener.html"], (req, res) => {
    const query = req.originalUrl.slice(req.path.length);
    res.redirect(301, `/directional-bias.html${query}`);
  });
  // TradeHunter → Market Matrix lives at a TradeHunter path; the .html file
  // stays reachable too, like every other page.
  app.get(["/tradehunter/gann", "/gann"], (req, res) => {
    res.sendFile(path.join(__dirname, "..", "public", "gann.html"));
  });
  app.get(["/tradehunter/market-matrix", "/market-matrix"], (req, res) => {
    res.sendFile(path.join(__dirname, "..", "public", "market-matrix.html"));
  });
  app.get("/tradehunter/tradingchart", (req, res) => {
    res.sendFile(path.join(__dirname, "..", "public", "tradingchart.html"));
  });
  // Market Q&A knowledge base: short URLs alongside /qa.html.
  app.get(["/qa", "/knowledge-base"], (req, res) => {
    res.sendFile(path.join(__dirname, "..", "public", "qa.html"));
  });
  // A stable link for phone Shortcuts (and bookmarks) to the glossary's
  // "Random topic" button: every hit redirects to a different random concept.
  // Picked server-side and served no-store, so a cached response can't pin it
  // to one concept. Stays behind site auth like every other page.
  app.get(["/random-topic", "/concept/random"], (req, res) => {
    const { ALL_GLOSSARY, pickRandomEntry, conceptHref } = require("../public/assets/js/indicators.js");
    const pick = pickRandomEntry(ALL_GLOSSARY, [], null);
    res.setHeader("Cache-Control", "no-store");
    res.redirect(302, pick ? conceptHref(pick) : "/indicators.html");
  });
  app.use(express.static(path.join(__dirname, "..", "public"), {
    setHeaders(res, filePath) {
      if (filePath.endsWith("reporter.html")) {
        res.setHeader("Cache-Control", "no-store");
      }
    },
  }));
  app.use("/layout-screenshots", express.static(layoutScreenshotsDir));
  app.use("/ai-analysis-screenshots", express.static(aiAnalysisScreenshotsDir));
  // Behind site auth (registered after requireAccess), like the page itself.
  app.use("/potential-buys-images", express.static(potentialBuysStore.dir, {
    setHeaders(res) {
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Cache-Control", "private, max-age=31536000, immutable");
    },
  }));
  app.use("/active-trade-shots-images", express.static(activeTradeShotsStore.dir, {
    setHeaders(res) {
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Cache-Control", "private, max-age=31536000, immutable");
    },
  }));

  // One page with the day's Economics, Stocks and Crypto top 10, gathered from
  // what the phone and the Reporter Room already made (routes/daily-top-news.js).
  app.get(["/briefings/top-10", "/briefings/top-10/"], (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.sendFile(path.join(__dirname, "..", "public", "top-news.html"));
  });

  // The Reporter menu's desk pages now show what the phone Shortcut generated
  // (see routes/phone-briefings.js) instead of generating through the API.
  // The old desk URLs stay reachable and land on the page that replaced them.
  app.get(["/briefings/:category", "/briefings/:category/"], (req, res, next) => {
    if (!PHONE_BRIEFING_PAGES.has(req.params.category)) {
      next();
      return;
    }
    res.setHeader("Cache-Control", "no-store");
    res.sendFile(path.join(__dirname, "..", "public", "briefing.html"));
  });
  // A Shortcut pointed at the page's own address pushes there: the same keyed
  // route as POST /api/phone-briefings/<desk>. Before this the POST was sent
  // to the login page and the Shortcut reported a lost connection.
  const phoneBriefingsRouter = createPhoneBriefingsRouter({
    briefingStore: phoneBriefingStore,
    requireLedgerKey,
    rateLimitPerMinute: config.broadcastLedger.rateLimitPerMinute,
  });
  app.post(["/briefings/:category", "/briefings/:category/"], (req, res, next) => {
    const originalUrl = req.url;
    req.url = `/${encodeURIComponent(req.params.category)}`;
    phoneBriefingsRouter(req, res, (err) => {
      req.url = originalUrl;
      next(err);
    });
  });
  app.get("/emerging-markets.html", (req, res) => res.redirect(301, "/briefings/geopolitics"));
  app.get("/economics-top-10.html", (req, res) => res.redirect(301, "/briefings/economics"));
  app.get("/markets-top-10.html", (req, res) => res.redirect(301, "/briefings/stocks"));

  app.use(
    "/api/health",
    createHealthRouter({
      onchainService,
      etherscanService,
      covalentService,
      dataSource: config.onchain.dataSourceLabel,
      adminKey: config.admin.apiKey,
    }),
  );
  app.use("/api/ai-analysis", createAIAnalysisRouter({ aiAnalysisService, telegramService, requireAdmin }));
  app.use(
    "/api/layout-analysis",
    createLayoutAnalysisRouter({ layoutAnalysisService, telegramService, requireAdmin }),
  );
  app.use("/api/pattern-scanner", createPatternScannerRouter({ patternScannerService, screenerSettingsService }));
  app.use("/api/signal-screener", createSignalScreenerRouter({ signalScreenerService, usdtDominanceService }));
  // Two views of the screener above, one engine behind both: direction and
  // location are separate questions and now separate pages, but they share a
  // single cached scan per symbol + interval.
  app.use(
    "/api/directional-bias",
    createDirectionalBiasRouter({ signalScreenerService, usdtDominanceService, screenerSettingsService }),
  );
  app.use("/api/local-extremes", createLocalExtremesRouter({ signalScreenerService, screenerSettingsService }));
  // Gann Intelligence: read-only geometry over the same cached candles the
  // screeners use. No candle fetcher, no trading side effects.
  const gannService = new GannService({ signalScreenerService, cache });
  app.use("/api/gann", createGannRouter({ gannService }));
  app.use("/api/open-interest", createOpenInterestRouter({ openInterestService }));
  app.use("/api/cross-market-oi", createCrossMarketOiRouter({ crossMarketOiService }));
  // Constructed here, started by server.js: no socket or timer exists until
  // start() runs, so tests and the build check stay timer-free.
  const kucoinLiveTradesService = new KucoinLiveTradesService({
    enabled: config.kucoinLiveTrades.enabled,
    instruments: new KucoinInstrumentRegistry({
      baseUrl: config.kucoinLiveTrades.restBaseUrl,
      timeoutMs: 4500,
      fallback: config.kucoinLiveTrades.restBaseUrl === "https://api.kucoin.com"
        ? require("./services/kucoin-live-trades/instrument-snapshot.json") : null,
    }),
    urls: { spot: config.kucoinLiveTrades.spotWsUrl, futures: config.kucoinLiveTrades.futuresWsUrl },
    staleAfterMs: config.kucoinLiveTrades.staleAfterMs,
    maxClients: config.kucoinLiveTrades.maxClients,
  });
  app.use("/api/kucoin-live-trades", createKucoinLiveTradesRouter({ kucoinLiveTradesService }));
  // Settings owns the universes above. Reads are open like the screeners
  // themselves; writes take the browser-management guard (owner session or
  // admin key), the same one the X Intelligence registry uses.
  app.use(
    "/api/screener-settings",
    createScreenerSettingsRouter({ screenerSettingsService, requireAdmin: requireXAdmin }),
  );
  app.use(
    "/api/rsi-matrix",
    createRsiMatrixRouter({ rsiMatrixService, rsiMatrixSettingsService, requireAdmin: requireXAdmin }),
  );
  app.use("/api/market-matrix", createMarketMatrixRouter({ marketMatrixService }));
  app.use("/api/strategy-engine", createStrategyEngineRouter({ strategyEngineService }));
  app.use(
    "/api/decision",
    createDecisionRouter({
      decisionEngineService,
      tradeJournalService,
      requireAdmin,
    }),
  );
  app.use("/api/trading-lab", createTradingLabRouter({ tradingLabService, backtestService, signalActionStore, experimentStore, researchQueue, signalScreenerService, tradeJournalService, requireAdmin }));
  app.use("/api/live-scanner", createLiveScannerRouter({ liveScannerService, requireAdmin }));
  app.use("/api/watchlist", createWatchlistRouter({ watchlistService, requireAdmin }));
  // Overview v2 "My notes", synced across devices for the signed-in owner.
  app.use("/api/overview-notes", createOverviewNotesRouter({ overviewNotesService, requireAdmin: requireXAdmin }));
  app.use(
    "/api/potential-buys",
    createPotentialBuysRouter({
      potentialBuysStore,
      requireLedgerKey,
      rateLimitPerMinute: config.broadcastLedger.rateLimitPerMinute,
    }),
  );
  // No phone upload route here (no ledger key): owner session only.
  app.use("/api/active-trade-shots", createPotentialBuysRouter({ potentialBuysStore: activeTradeShotsStore }));
  app.use("/api/trade-context", createTradeContextRouter({ tradeContextService }));
  app.use("/api/bot-commands", createBotCommandsRouter({ botCommandsService }));
  app.use("/api/pattern-tracker", createPatternTrackerRouter({ patternTrackerService, signalBotService }));
  app.use("/api/onchain", createOnchainRouter({ onchainService, onchainIntelligenceService }));
  app.use("/api/overview", createOverviewRouter({ overviewService }));
  app.use("/api/market-session", createMarketSessionRouter());
  app.use("/api/macro/calendar", createMacroCalendarRouter({ marketDataService, cache }));
  app.use(
    "/api/broadcast-ledger",
    createBroadcastLedgerRouter({
      broadcastLedgerStore,
      broadcastIngestService,
      telegramService: newsTelegramService,
      // The watch polls the dashboard bot while news goes out through the news
      // bot. Preflight needs both to report on that asymmetry honestly.
      watchTelegramService: telegramService,
      config,
      bootedAt: new Date().toISOString(),
      notificationService: broadcastLedgerNotificationService,
      requireAdmin,
      requireLedgerKey,
      ledgerKey: config.broadcastLedger.apiKey,
      adminKey: config.admin.apiKey,
      rateLimitPerMinute: config.broadcastLedger.rateLimitPerMinute,
    }),
  );
  app.use(
    "/api/reporter-news",
    createReporterNewsLogRouter({
      newsLogStore: reporterNewsLogStore,
      requireLedgerKey,
      requireApproverKey,
      rateLimitPerMinute: config.broadcastLedger.rateLimitPerMinute,
    }),
  );
  app.use("/api/phone-briefings", phoneBriefingsRouter);
  app.use("/api/briefing-ai", createBriefingAiRouter({
    aiSettings: briefingAiSettings,
    providers: aiProviders,
    reporterService,
    requireAdmin,
  }));
  app.use("/api/desk-telegram", createDeskTelegramRouter({
    briefingStore: phoneBriefingStore,
    reporterService,
    telegramService,
    broadcastLedgerStore,
    requireAdmin,
  }));
  app.locals.newsBatchRequests = new NewsBatchRequestService({ store: new NewsBatchRequestStore({ dataDir }) });
  app.use("/api/news-batch-requests", createNewsBatchRequestsRouter({
    service: app.locals.newsBatchRequests,
    requireOwner: requireXAdmin,
  }));
  app.use("/api/daily-top-news", createDailyTopNewsRouter({
    briefingStore: phoneBriefingStore,
    reporterService,
    runStore: top10RunStore,
    farmbotTop10,
    requireAdmin,
  }));
  app.use("/api/farmclaw/news-previews", createFarmclawNewsPreviewsRouter());
  // Direct X post → FarmBot Queue, bypassing the FarmClaw agent.
  app.use("/api/farmbot/x-links", createFarmbotXLinksRouter({ requireAdmin: requireXAdmin }));
  app.use(
    "/api/farmclaw/handoffs",
    createFarmclawHandoffRouter({
      handoffStore: farmclawHandoffStore,
      pusher: farmclawPusher,
      requireAdmin: requireXAdmin,
      requireLedgerKey,
      ledgerKey: config.broadcastLedger.apiKey,
      adminKey: config.admin.apiKey,
      rateLimitPerMinute: config.broadcastLedger.rateLimitPerMinute,
    }),
  );
  app.use(
    "/api/daily-report",
    createReporterRouter({ reporterService, masterNewsService, telegramService, broadcastLedgerStore, requireAdmin }),
  );
  app.use(
    "/api/newsroom",
    createNewsroomRouter({
      newsroomService,
      cycleStore: newsroomCycleStore,
      broadcastLedgerStore,
      requireAdmin,
    }),
  );
  app.use("/api/telegram", createTelegramRouter({ telegramService, requireAdmin }));
  const youtubePlaybackStore = new YoutubePlaybackStore({ dataDir });
  app.use("/api/youtube/playback", createYoutubePlaybackRouter({ store: youtubePlaybackStore, requireAdmin: requireXAdmin }));
  app.use(
    "/api/public-playback",
    createPublicPlaybackRouter({
      store: youtubePlaybackStore,
      syncKey: config.youtube.playbackSyncKey,
      allowedOrigins: config.publicFeeds.allowedOrigins,
    }),
  );
  app.use(
    "/api/youtube",
    createYoutubeRouter({
      youtubeService,
      channelRegistry: youtubeChannelRegistry,
      channelIdOverrides: config.youtube.channelIds,
      summaryService: youtubeSummaryService,
      requireAdmin,
    }),
  );
  app.use(
    "/api/public-feeds",
    createPublicFeedsRouter({
      youtubeService,
      channelRegistry: youtubeChannelRegistry,
      channelIdOverrides: config.youtube.channelIds,
      summaryService: youtubeSummaryService,
      xFeedService,
      accountRegistry: xAccountRegistry,
      templateRegistry: xTemplateRegistry,
      ...config.publicFeeds,
    }),
  );
  app.use(
    "/api/x",
    createXFeedRouter({
      xFeedService,
      accountRegistry: xAccountRegistry,
      templateRegistry: xTemplateRegistry,
      requireAdmin: requireXAdmin,
      // The general sender, not the news one: an X post broadcast goes where
      // the operator ticked, and carries no category for news routing to act
      // on.
      telegramService,
      broadcastChannels: config.xBroadcast.channels,
      broadcastChannelStore: xBroadcastChannelStore,
      farmclawHandoffStore,
      farmclawPusher,
      xFollowingService,
    }),
  );

  app.use((req, res) => {
    res.status(404).json({ error: "Not found" });
  });

  app.use((err, req, res, next) => {
    const status = err.statusCode || err.status || 500;
    const message = err.expose || status < 500 ? err.message : "Internal server error";

    if (status >= 500) {
      console.error(err);
    }

    res.status(status).json({ error: message });
  });

  // The interval loop is started by server.js, not here — createApp() is also
  // used by tests and the build check, which must not leave timers running.
  app.locals.signalBot = signalBotService;
  app.locals.broadcastIngest = broadcastIngestService;
  app.locals.liveScanner = liveScannerService;
  app.locals.liveResearch = liveResearchService;
  app.locals.rsiMatrix = rsiMatrixService;
  // Timer, so server.js starts it (never createApp()).
  app.locals.publicFeedSummarizer = new PublicFeedSummarizer({
    summaryService: youtubeSummaryService,
    youtubeService,
    channelRegistry: youtubeChannelRegistry,
    resolveChannels: (channels) => resolveYoutubeChannels(config.youtube.channelIds, channels),
    categoryIds: config.publicFeeds.youtubeCategories,
    perDay: config.publicFeeds.autoSummariesPerDay,
    reserve: config.publicFeeds.summaryReserve,
  });
  app.locals.farmclawPusher = farmclawPusher;
  app.locals.kucoinLiveTrades = kucoinLiveTradesService;

  return app;
}

module.exports = { createApp, matchesSecret };
