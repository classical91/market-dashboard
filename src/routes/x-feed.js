const express = require("express");
const { DATA_STATES, worstDataState, safeDataState } = require("../services/x-feed");
const { DEFAULT_CATEGORIES } = require("../services/x-account-registry");
const { DEFAULT_TEMPLATE_ID } = require("../services/x-template-registry");
const { selectTargets } = require("../services/x-broadcast-channels");
const { createServiceError } = require("../utils/errors");
const { handoffResponse, requestAndPush } = require("./farmclaw-handoffs");

function asyncRoute(handler) {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

function sortByPublishedDateDesc(items) {
  return items.sort((a, b) => {
    const aTime = a.publishedAt ? new Date(a.publishedAt).getTime() : 0;
    const bTime = b.publishedAt ? new Date(b.publishedAt).getTime() : 0;
    return bTime - aTime;
  });
}

function isoTimes(values) {
  return values
    .filter(Boolean)
    .map((value) => new Date(value).getTime())
    .filter((time) => Number.isFinite(time));
}

function newestIso(values) {
  const times = isoTimes(values);
  return times.length ? new Date(Math.max(...times)).toISOString() : null;
}

/**
 * The conservative aggregate. "All accounts were checked N ago" is only
 * honest if it uses the account checked longest ago — anything else lets a
 * single fresh account speak for the ones served from a 15-minute cache.
 * Returns null when any account was never checked at all.
 */
function oldestIso(values) {
  if (values.some((value) => !value)) return null;
  const times = isoTimes(values);
  return times.length === values.length && times.length ? new Date(Math.min(...times)).toISOString() : null;
}

/**
 * The worst case among accounts that actually confirmed something — which is
 * exactly the set whose posts are on screen. Accounts that never succeeded
 * contribute no cards, so excluding them does not understate anything; using
 * the *newest* confirmation instead would, on a mixed feed.
 */
function oldestConfirmedIso(values) {
  const times = isoTimes(values);
  return times.length ? new Date(Math.min(...times)).toISOString() : null;
}

/**
 * The response is authoritative about freshness so the client never has to
 * infer provider health from `posts.length`. Every account reports when it
 * was last checked, when it was last successfully fetched, and which provider
 * answered — separately from how old its newest post is.
 */
function describeAccount(account, feed) {
  const base = {
    handle: account.handle,
    label: account.label,
    category: account.category,
  };

  if (feed && !feed.error) {
    return {
      ...base,
      posts: feed.posts,
      source: feed.source || "api",
      provider: feed.provider || null,
      providerState: feed.providerState || null,
      // Never defaults to live: a feed with no freshness metadata is one we
      // cannot vouch for, not one we confirmed.
      dataState: safeDataState(feed),
      lastCheckedAt: feed.lastAttemptAt || null,
      lastSuccessfulFetchAt: feed.lastSuccessfulFetchAt || null,
      newestPostAt: feed.newestPostAt || null,
      archival: Boolean(feed.archival),
      stale: Boolean(feed.stale),
      ...(feed.staleReason ? { staleReason: feed.staleReason } : {}),
    };
  }

  return {
    ...base,
    error: feed?.error || "Failed to load feed",
    provider: feed?.provider || null,
    providerState: feed?.providerState || null,
    dataState: DATA_STATES.UNAVAILABLE,
    lastCheckedAt: feed?.lastAttemptAt || null,
    lastSuccessfulFetchAt: feed?.lastSuccessfulFetchAt || null,
    newestPostAt: null,
  };
}

function assertKnownTemplateHandles(input, accountRegistry) {
  const known = new Set(accountRegistry.list().map((account) => account.handle.toLowerCase()));
  const unknown = (Array.isArray(input?.handles) ? input.handles : [])
    .map((entry) => String(entry || "").replace(/^@+/, "").toLowerCase())
    .filter((handle) => handle && !known.has(handle));
  if (unknown.length) {
    throw createServiceError(`Template references untracked X account @${unknown[0]}`, 400);
  }
}

// The most handles one /api/x/handles call may name.
const MAX_HANDLES_FEED = 25;

function createXFeedRouter({
  xFeedService,
  accountRegistry,
  templateRegistry,
  requireAdmin,
  telegramService = null,
  broadcastChannels = [],
  broadcastChannelStore = null,
  farmclawHandoffStore = null,
  farmclawPusher = null,
  xFollowingService = null,
}) {
  const router = express.Router();

  // Read per request: the list is editable from Settings, so channels
  // captured at boot would keep offering a room someone just removed.
  function currentChannels() {
    return broadcastChannelStore ? broadcastChannelStore.list() : broadcastChannels;
  }

  function channelSnapshot() {
    return broadcastChannelStore
      ? broadcastChannelStore.snapshot()
      : { source: "env", channels: broadcastChannels, envChannels: broadcastChannels };
  }

  router.get(
    "/accounts",
    asyncRoute(async (req, res) => {
      // Read per request: the tracked list is editable at runtime now, so a
      // list captured at boot would serve deleted accounts until a restart.
      const templateId = req.query.template || DEFAULT_TEMPLATE_ID;
      const template = templateRegistry.get(templateId);
      const accounts = templateRegistry.resolveAccounts(template.id, accountRegistry.list());
      const feeds = await xFeedService.getAccountFeeds(accounts.map((account) => account.handle));
      const payload = accounts.map((account) => describeAccount(account, feeds.get(account.handle)));

      const posts = sortByPublishedDateDesc(
        payload.flatMap((account) =>
          (account.posts || []).map((post) => ({
            ...post,
            handle: account.handle,
            label: account.label,
            // The card's tag names the template the feed was asked for, which
            // is how posts are sorted into themes. The account's own category
            // is free text, and every account added from the form used to
            // start on "Market Data" whatever theme it joined.
            category: template.name,
          })),
        ),
      );

      const counts = payload.reduce((acc, account) => {
        acc[account.dataState] = (acc[account.dataState] || 0) + 1;
        return acc;
      }, {});

      res.json({
        template,
        // Worst-of across accounts: the feed as a whole is only "live" when
        // every account was confirmed current on this refresh.
        status: worstDataState(payload.map((account) => account.dataState)),
        // When this response was assembled — not when X was last contacted.
        // A response served from the 15-minute feed cache is generated now
        // and checked some time ago, and the two must not be conflated.
        generatedAt: new Date().toISOString(),
        lastCheckedAt: oldestIso(payload.map((account) => account.lastCheckedAt)),
        mostRecentSuccessfulFetchAt: newestIso(
          payload.map((account) => account.lastSuccessfulFetchAt),
        ),
        // The conservative counterpart, and the one a "how old is this?"
        // banner should quote: the freshest account must not speak for the
        // rest of a mixed feed.
        oldestSuccessfulFetchAt: oldestConfirmedIso(
          payload.map((account) => account.lastSuccessfulFetchAt),
        ),
        newestPostAt: newestIso(payload.map((account) => account.newestPostAt)),
        counts,
        providers: xFeedService.providerHealth(),
        posts,
        failedFeeds: payload.filter((account) => account.error),
        staleFeeds: payload.filter((account) => account.stale),
        accounts: payload,
      });
    }),
  );

  if (requireAdmin) {
    router.get(
      "/accounts/status",
      requireAdmin,
      asyncRoute(async (req, res) => {
        const template = templateRegistry.get(DEFAULT_TEMPLATE_ID);
        const accounts = templateRegistry.resolveAccounts(template.id, accountRegistry.list())
          .map(({ handle }) => xFeedService.getCachedAccountStatus(handle));
        res.set("Cache-Control", "no-store");
        res.json({
          accounts,
          lastCheckedAt: oldestIso(accounts.map((account) => account.lastCheckedAt)),
          oldestSuccessfulFetchAt: oldestConfirmedIso(accounts.map((account) => account.lastSuccessfulFetchAt)),
          providers: xFeedService.providerHealth(),
        });
      }),
    );

    // Posts for a list of handles the caller names, for Main Hub's "AI on X"
    // feed. Main Hub keeps that list in its own Settings. This uses the same
    // per-handle cache and provider fallbacks as /accounts. An uncached handle
    // can spend X API credits, so the route is admin-gated and capped.
    router.get(
      "/handles",
      requireAdmin,
      asyncRoute(async (req, res) => {
        const raw = String(req.query.handles || "");
        const handles = [];
        for (const entry of raw.split(",")) {
          const handle = entry.trim().replace(/^@+/, "");
          if (!handle) continue;
          if (!/^[A-Za-z0-9_]{1,15}$/.test(handle)) {
            throw createServiceError(`"${handle.slice(0, 20)}" is not a valid X handle`, 400);
          }
          if (!handles.some((existing) => existing.toLowerCase() === handle.toLowerCase())) handles.push(handle);
        }
        if (!handles.length) throw createServiceError("Name at least one X handle in ?handles=", 400);
        if (handles.length > MAX_HANDLES_FEED) {
          throw createServiceError(`At most ${MAX_HANDLES_FEED} handles can be read at once`, 400);
        }

        const feeds = await xFeedService.getAccountFeeds(handles);
        const payload = handles.map((handle) =>
          describeAccount({ handle, label: handle, category: "" }, feeds.get(handle)),
        );
        const posts = sortByPublishedDateDesc(
          payload.flatMap((account) =>
            (account.posts || []).map((post) => ({ ...post, handle: account.handle, label: account.label })),
          ),
        );
        res.set("Cache-Control", "no-store");
        res.json({
          status: worstDataState(payload.map((account) => account.dataState)),
          generatedAt: new Date().toISOString(),
          lastCheckedAt: oldestIso(payload.map((account) => account.lastCheckedAt)),
          oldestSuccessfulFetchAt: oldestConfirmedIso(payload.map((account) => account.lastSuccessfulFetchAt)),
          newestPostAt: newestIso(payload.map((account) => account.newestPostAt)),
          posts,
          failedFeeds: payload.filter((account) => account.error).map((account) => account.handle),
        });
      }),
    );
  }

  // Template definitions are public for the same reason account metadata is:
  // the page needs them to render its switcher before an admin action occurs.
  router.get(
    "/templates",
    asyncRoute(async (req, res) => {
      res.json({
        templates: templateRegistry.list(),
        defaultTemplateId: DEFAULT_TEMPLATE_ID,
        registry: templateRegistry.describe(),
      });
    }),
  );

  // Reading the tracked list needs no admin key: it returns the same handles,
  // labels and categories that /accounts already serves publicly, and the
  // manage panel has to render before anyone can be asked for a key.
  router.get(
    "/accounts/config",
    asyncRoute(async (req, res) => {
      res.json({
        accounts: accountRegistry.list(),
        categories: DEFAULT_CATEGORIES,
        registry: accountRegistry.describe(),
      });
    }),
  );

  // Inactive-follows scan. Admin-gated because every uncached scan spends X
  // API credits; the inactivity cut-off is applied in the browser, so moving
  // it never triggers another scan.
  if (requireAdmin && xFollowingService) {
    router.get(
      "/following",
      requireAdmin,
      asyncRoute(async (req, res) => {
        const refresh = req.query.refresh === "1" || req.query.refresh === "true";
        const result = await xFollowingService.getFollowing(req.query.handle, { refresh });
        res.set("Cache-Control", "no-store");
        res.json(result);
      }),
    );
  }

  // Mutations are admin-gated. Both are deliberately synchronous with respect
  // to X: no upstream call is made, so a rejected token or a rate-limited
  // provider can neither block account management nor half-apply a change.
  if (requireAdmin) {
    router.post(
      "/templates",
      requireAdmin,
      asyncRoute(async (req, res) => {
        assertKnownTemplateHandles(req.body, accountRegistry);
        const template = templateRegistry.create(req.body || {});
        res.status(201).json({ template, templates: templateRegistry.list() });
      }),
    );

    router.put(
      "/templates/order",
      requireAdmin,
      asyncRoute(async (req, res) => {
        const templates = templateRegistry.reorder(req.body?.ids);
        res.json({ templates });
      }),
    );

    router.put(
      "/templates/:id",
      requireAdmin,
      asyncRoute(async (req, res) => {
        assertKnownTemplateHandles(req.body, accountRegistry);
        const template = templateRegistry.update(req.params.id, req.body || {});
        res.json({ template, templates: templateRegistry.list() });
      }),
    );

    // Membership-only endpoints, so the page's account panel can put an
    // already-tracked handle into the theme on screen without sending back a
    // whole template body. Editing the template wholesale through PUT
    // /templates/:id is still how the template manager saves; these exist
    // because a one-account change should not have to round-trip the rest of
    // the list, which is also how two admins editing one theme lose each
    // other's work.
    router.post(
      "/templates/:id/accounts",
      requireAdmin,
      asyncRoute(async (req, res) => {
        const handle = String(req.body?.handle || "").replace(/^@+/, "").trim();
        if (!handle) throw createServiceError("An X handle is required", 400);
        const tracked = accountRegistry
          .list()
          .find((account) => account.handle.toLowerCase() === handle.toLowerCase());
        if (!tracked) {
          throw createServiceError(`@${handle} is not a tracked X account`, 400);
        }
        const template = templateRegistry.get(req.params.id);
        const added = templateRegistry.addHandleToTemplate(template.id, tracked.handle);
        res.status(added ? 201 : 200).json({
          added,
          handle: tracked.handle,
          template: templateRegistry.get(template.id),
          templates: templateRegistry.list(),
          accounts: accountRegistry.list(),
        });
      }),
    );

    router.delete(
      "/templates/:id/accounts/:handle",
      requireAdmin,
      asyncRoute(async (req, res) => {
        const template = templateRegistry.get(req.params.id);
        const removed = templateRegistry.removeHandleFromTemplate(template.id, req.params.handle);
        // The global account is deliberately untouched: removing an account
        // from one theme must not delete it from the others or drop its
        // cached feed data.
        res.json({
          removed,
          handle: String(req.params.handle || "").replace(/^@+/, ""),
          template: templateRegistry.get(template.id),
          templates: templateRegistry.list(),
          accounts: accountRegistry.list(),
        });
      }),
    );

    router.post(
      "/templates/:id/duplicate",
      requireAdmin,
      asyncRoute(async (req, res) => {
        const template = templateRegistry.duplicate(req.params.id, req.body || {});
        res.status(201).json({ template, templates: templateRegistry.list() });
      }),
    );

    router.delete(
      "/templates/:id",
      requireAdmin,
      asyncRoute(async (req, res) => {
        const removed = templateRegistry.remove(req.params.id);
        res.json({ removed, templates: templateRegistry.list() });
      }),
    );

    router.post(
      "/accounts/config",
      requireAdmin,
      asyncRoute(async (req, res) => {
        // Validated before the account is written, because the membership is
        // added by a hook whose failure is only logged: an id that names no
        // theme would otherwise leave the account tracked and in no theme at
        // all, which looks exactly like the bug this endpoint now fixes.
        if (req.body?.template) templateRegistry.get(req.body.template);
        const account = accountRegistry.add(req.body || {});
        // Templates travel with the response because the add also wrote a
        // membership — into the theme the body named, or the default one.
        // Without them the panel would have to re-fetch to learn where the
        // account actually landed.
        res.status(201).json({
          added: account,
          accounts: accountRegistry.list(),
          templates: templateRegistry.list(),
        });
      }),
    );

    // Label and category edits from Settings → X Intelligence. Theme
    // membership has its own endpoints above; the handle itself is immutable.
    router.patch(
      "/accounts/config/:handle",
      requireAdmin,
      asyncRoute(async (req, res) => {
        const body = req.body || {};
        const changes = {};
        if (body.label !== undefined) changes.label = body.label;
        if (body.category !== undefined) changes.category = body.category;
        const updated = accountRegistry.update(req.params.handle, changes);
        res.json({ updated, accounts: accountRegistry.list() });
      }),
    );

    router.delete(
      "/accounts/config/:handle",
      requireAdmin,
      asyncRoute(async (req, res) => {
        const removed = accountRegistry.remove(req.params.handle);
        // A global delete drops the handle from every template, so the
        // caller's template copies are stale as of this response.
        res.json({
          removed,
          accounts: accountRegistry.list(),
          templates: templateRegistry.list(),
        });
      }),
    );
  }

  /* ── Broadcasting a post to Telegram ──────────────────────────────────

     The dashboard could already send an X post somewhere: by hand, by copying
     the link off the card and pasting it into a room. What it could not do is
     say *which* rooms, which is the whole reason the copy-and-paste survived.

     Both endpoints are admin-gated. The channel list is not secret in the way
     the bot token is, but it names private chat and topic ids, and
     /api/telegram/diagnose is already guarded for exactly that reason —
     serving the same detail unguarded here would be a way around it. */
  if (requireAdmin) {
    router.get(
      "/broadcast/channels",
      requireAdmin,
      asyncRoute(async (req, res) => {
        const snapshot = channelSnapshot();
        res.json({
          // Two separate failures, reported separately: no bot to send with,
          // and nowhere configured to send to. A picker that just says
          // "unavailable" leaves the operator guessing which one to fix.
          configured: Boolean(telegramService && telegramService._botToken && snapshot.channels.length),
          botConfigured: Boolean(telegramService && telegramService._botToken),
          ...snapshot,
        });
      }),
    );

    // The Settings page edits the list. Saved, it replaces the environment's
    // channels for this button only; reset hands control back to them.
    router.put(
      "/broadcast/channels",
      requireAdmin,
      asyncRoute(async (req, res) => {
        if (!broadcastChannelStore) {
          throw createServiceError("Broadcast channels are set by the environment on this deploy", 503);
        }
        res.json(broadcastChannelStore.save((req.body || {}).channels));
      }),
    );

    router.post(
      "/broadcast/channels/reset",
      requireAdmin,
      asyncRoute(async (req, res) => {
        if (!broadcastChannelStore) {
          throw createServiceError("Broadcast channels are set by the environment on this deploy", 503);
        }
        res.json(broadcastChannelStore.reset());
      }),
    );

    router.post(
      "/broadcast",
      requireAdmin,
      asyncRoute(async (req, res) => {
        const body = req.body || {};
        const text = typeof body.text === "string" ? body.text.trim() : "";
        const url = typeof body.url === "string" ? body.url.trim() : "";
        if (!text && !url) {
          throw createServiceError("Nothing to broadcast: the post has no text or link", 400);
        }
        if (url && !/^https?:\/\//i.test(url)) {
          throw createServiceError("url must be an http(s) link", 400);
        }

        // Telegram fetches this itself, so a non-http value would either be
        // rejected upstream or point the API at something that is not a
        // picture. Dropped rather than refused: a post is still worth sending
        // without its image.
        const image = typeof body.image === "string" ? body.image.trim() : "";
        const photoUrl = /^https?:\/\//i.test(image) ? image : "";

        const selection = selectTargets(currentChannels(), body.channels);
        if (!selection.ok) throw createServiceError(selection.reason, 400);

        if (!telegramService || !telegramService._botToken) {
          throw createServiceError("Telegram is not configured (set TELEGRAM_BOT_TOKEN)", 400);
        }

        const result = await telegramService.postXPost(
          { handle: body.handle, text, url, image: photoUrl },
          { targets: selection.targets },
        );

        // Labels, not chat ids, so the page can name what it reached in the
        // same words the picker offered.
        const byTarget = new Map(selection.channels.map((channel) => [
          `${channel.chatId}:${channel.threadId || ""}`,
          channel,
        ]));
        res.json({
          ok: true,
          sent: result.posted,
          failed: result.failed,
          destinations: result.destinations.map((destination) => {
            const channel = byTarget.get(`${destination.chatId}:${destination.threadId || ""}`);
            return {
              id: channel ? channel.id : null,
              label: channel ? channel.label : destination.chatId,
              status: destination.status,
              error: destination.error,
              ...(destination.photoDropped ? { photoDropped: destination.photoDropped } : {}),
            };
          }),
        });
      }),
    );
  }

  /* Queue one post for FarmClaw. Kept as an alias of POST
     /api/farmclaw/handoffs: it used to relay the link through the dashboard's
     Telegram bot and call that success, but a bot's outbound message is not
     an inbound event FarmClaw acts on. Now it queues and, when the OpenClaw
     hook is configured, sends the post to the FarmClaw agent right away;
     success is a receipt on the handoff, which the button polls for. */
  if (requireAdmin) {
    router.post(
      "/farmclaw",
      requireAdmin,
      asyncRoute(async (req, res) => {
        if (!farmclawHandoffStore) {
          throw createServiceError("FarmClaw handoff queue is not available", 503);
        }
        const result = await requestAndPush(farmclawHandoffStore, farmclawPusher, req.body || {});
        res.status(result.created ? 201 : 200).json(handoffResponse(farmclawHandoffStore, result, farmclawPusher));
      }),
    );
  }

  // Admin-only: reports provider health and where the persistent cache
  // actually lives, so a token failure can be told apart from a volume that
  // was never mounted. Never exposes the token itself.
  if (requireAdmin) {
    router.get(
      "/diagnostics",
      requireAdmin,
      asyncRoute(async (req, res) => {
        res.json({
          generatedAt: new Date().toISOString(),
          providers: xFeedService.providerHealth(),
          cache: xFeedService.cacheDiagnostics(),
          registry: accountRegistry.describe(),
          templateRegistry: templateRegistry.describe(),
        });
      }),
    );

    router.post(
      "/diagnostics/reset-circuits",
      requireAdmin,
      asyncRoute(async (req, res) => {
        res.json({ reset: true, providers: xFeedService.resetCircuits() });
      }),
    );
  }

  return router;
}

module.exports = { createXFeedRouter };
