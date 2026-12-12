const { createServiceError } = require("../utils/errors");

const TELEGRAM_API = "https://api.telegram.org";
const MAX_MSG_LEN = 4096;
const MAX_CAPTION_LEN = 1024;
const AI_ANALYSIS_TELEGRAM_WORD_LIMIT = 150;
// Leaves headroom below Telegram's hard caption cap for HTML-entity escaping
// (e.g. "&" -> "&amp;") to expand the string a little without tipping it over.
const CAPTION_SAFETY_MARGIN = 100;

function escapeHtml(text) {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function formatForTelegram(raw) {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\*\*(.*?)\*\*/g, "<b>$1</b>");
}

// A URL, allowing one level of balanced parentheses inside it (Wikipedia-style).
const URL_PATTERN = String.raw`https?:\/\/(?:[^\s()<>\]]|\([^\s()<>]*\))+`;
const MD_LINK_PATTERN = String.raw`\[[^\]\n]*\]\(\s*${URL_PATTERN}\s*\)`;
// "([coingecko.com](https://…))" and "([a](…), [b](…))": the web-search
// tool's inline citations.
const PAREN_CITATIONS = new RegExp(
  String.raw`[ \t]*\(\s*${MD_LINK_PATTERN}(?:\s*[,;]\s*${MD_LINK_PATTERN})*\s*\)`,
  "g",
);
const MD_LINK = new RegExp(String.raw`\[([^\]\n]*)\]\(\s*${URL_PATTERN}\s*\)`, "g");
const PAREN_URL = new RegExp(String.raw`[ \t]*\(\s*${URL_PATTERN}\s*\)`, "g");
const BARE_URL = new RegExp(String.raw`[ \t]*${URL_PATTERN}`, "g");
const DOMAIN_ONLY = /^\s*(?:www\.)?[\w-]+(?:\.[\w-]+)+\s*$/i;
const SOURCES_LINE = /^[-•]?\s*(?:sources?|citations?|references?)\s*(?::|$)/i;
const EMPTY_ITEM = /^\s*(?:[-*•]|\d+[.)])?\s*$/;

/**
 * Report text as a Telegram reader should see it: the stories without their
 * source links. The web-search model cites inline ("([coingecko.com](url))"),
 * and in a chat those turn every bullet into a wall of URLs. The sources are
 * not lost — the generation log keeps them, and the ledger receipt keeps the
 * text as generated. This only shapes what is posted.
 */
function stripCitations(raw) {
  const lines = String(raw || "").split("\n");
  const kept = [];
  for (const line of lines) {
    if (SOURCES_LINE.test(line.replace(/[*_#]/g, "").trim())) continue;
    const stripped = line
      .replace(PAREN_CITATIONS, "")
      .replace(MD_LINK, (match, label) => (DOMAIN_ONLY.test(label) ? "" : label))
      .replace(PAREN_URL, "")
      .replace(BARE_URL, "")
      .replace(/[ \t]*\(\s*\)/g, "")
      .replace(/(\S)[ \t]{2,}/g, "$1 ")
      .replace(/[ \t]+([.,;:!?])/g, "$1")
      .replace(/[ \t]+$/, "");
    // A line that held nothing but links ("- [reuters.com](…)") goes with them.
    if (line.trim() && EMPTY_ITEM.test(stripped)) continue;
    kept.push(stripped);
  }
  return kept.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

// Where a numbered story starts in a report body: "**#3 …", "#3 …", "3. …".
const STORY_START = /^\s*(?:#{1,4}\s+)?(?:\*\*|__)?\s*#?\d{1,2}(?:[.):]|\s)/;
const REPORT_DESKS = { Geopolitics: "geopolitics", Economics: "economics", Stock: "stocks", Crypto: "crypto" };

/**
 * Fit a report body into one Telegram message without breaking its markup.
 *
 * Cutting the formatted HTML at the length limit can split a "<b>…</b>" pair,
 * and Telegram then refuses the whole message ("can't find end tag"). So the
 * cut is made on the raw text, before formatting: whole trailing stories are
 * dropped until the formatted message fits, then a closing line says the rest
 * is on the dashboard. Only when not even the first story fits does it fall
 * back to dropping whole lines. Returns the body unchanged when it fits.
 */
function fitReportBody(body, { budget, more }) {
  const fits = (text) => formatForTelegram(text).length <= budget;
  if (fits(body)) return body;
  const lines = body.split("\n");
  const withMore = (count) => `${lines.slice(0, count).join("\n").trimEnd()}\n\n${more}`;
  const storyStarts = lines
    .map((line, index) => (STORY_START.test(line) ? index : -1))
    .filter((index) => index > 0);
  for (let i = storyStarts.length - 1; i >= 0; i -= 1) {
    if (fits(withMore(storyStarts[i]))) return withMore(storyStarts[i]);
  }
  for (let count = lines.length - 1; count > 0; count -= 1) {
    if (fits(withMore(count))) return withMore(count);
  }
  return more;
}

// Safety net for the rare case the model ignores its length instruction —
// cuts at the last word boundary within budget instead of mid-word, so an
// overflow reads as an intentionally shortened message rather than a broken
// one (e.g. "...bullish for crypto m" -> "...bullish for crypto…").
function truncate(text, max) {
  if (text.length <= max) return text;
  const slice = text.slice(0, max - 1);
  const lastSpace = slice.lastIndexOf(" ");
  const cut = lastSpace > max * 0.6 ? slice.slice(0, lastSpace) : slice;
  return cut.replace(/[.,;:!?-]+$/, "") + "…";
}

function visibleTextForWordCount(text) {
  return String(text || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/\*\*/g, "");
}

function countWords(text) {
  const trimmed = visibleTextForWordCount(text).trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

function formatNumber(value, digits = 2) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return n.toLocaleString("en-US", { maximumFractionDigits: digits });
}

function formatPrice(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const digits = n >= 100 ? 2 : n >= 1 ? 4 : 6;
  return n.toLocaleString("en-US", { maximumFractionDigits: digits });
}

function patternLabel(transition) {
  const direction = transition.to;
  const trend = transition.trendRegime || "MIXED";
  const indicators = transition.indicators || {};
  const checks = direction === "LONG" ? indicators.bullishChecks : indicators.bearishChecks;
  const rsiValue = Number(indicators.rsi);
  const adxValue = Number(indicators.adx);
  const strongTrend = Number.isFinite(adxValue) && adxValue >= 25;
  const resetLong = direction === "LONG" && Number.isFinite(rsiValue) && rsiValue >= 50 && rsiValue <= 62;
  const resetShort = direction === "SHORT" && Number.isFinite(rsiValue) && rsiValue <= 50 && rsiValue >= 38;

  if ((trend === "TREND_UP" && resetLong) || (trend === "TREND_DOWN" && resetShort)) return "trend_pullback";
  if (checks >= 5 && strongTrend) return "momentum_continuation";
  if (indicators.aboveVwap === (direction === "LONG") && indicators.volumeAboveAverage) return "vwap_volume_break";
  return direction === "LONG" ? "bullish_confluence" : direction === "SHORT" ? "bearish_confluence" : "signal_flip";
}

function evidenceLines(transition) {
  const direction = transition.to;
  const i = transition.indicators || {};
  const rows = [];
  const rsiValue = formatNumber(i.rsi, 1);
  const adxValue = formatNumber(i.adx, 1);
  const checks = direction === "LONG" ? i.bullishChecks : i.bearishChecks;

  if (checks != null) rows.push(`${direction === "LONG" ? "Bullish" : "Bearish"} checks ${checks}/6`);
  if (rsiValue) rows.push(`RSI ${rsiValue} ${direction === "LONG" ? "above" : "below"} 50`);
  if (i.macdBullish != null) rows.push(`MACD ${i.macdBullish ? "bullish" : "bearish"}`);
  if (i.aboveVwap != null) rows.push(`Price ${i.aboveVwap ? "above" : "below"} VWAP`);
  if (i.ema20AboveEma50 != null) rows.push(`EMA20 ${i.ema20AboveEma50 ? "above" : "below"} EMA50`);
  if (i.priceAboveEma200 != null) rows.push(`Price ${i.priceAboveEma200 ? "above" : "below"} EMA200`);
  if (i.volumeAboveAverage != null) rows.push(`Volume ${i.volumeAboveAverage ? "above" : "not above"} average`);
  if (adxValue) rows.push(`ADX ${adxValue}`);
  return rows.slice(0, 5);
}

function actionForTransition(actions, transition) {
  return (actions || []).find((action) => (
    action
    && action.symbol === transition.symbol
    && action.interval === transition.interval
    && action.direction === transition.to
  )) || null;
}

function groupSafeReason(reason) {
  return String(reason || "Trading Lab reviewed")
    .replace(/\s*\(paper trading disabled\)/gi, "")
    .replace(/\bwould\s+open\b/gi, "Setup passed review")
    .replace(/\bdry[- ]run\b/gi, "review")
    .replace(/\bpaper\s+trading\b/gi, "trading")
    .replace(/\bpaper\s+trade\b/gi, "tracked setup")
    .replace(/\bpaper\b/gi, "tracked");
}

function groupSafeStatus(status) {
  const normalized = String(status || "checked").toLowerCase();
  if (normalized === "dry-run") return "REVIEW";
  if (normalized === "opened") return "TRACKED";
  return normalized.toUpperCase();
}

/**
 * Escape `raw` so the result is at most `maxLength` characters.
 *
 * Cutting before escaping is the part that matters — slicing an already
 * escaped string can leave a half-written "&amp;", which makes Telegram
 * reject the whole message with "can't parse entities". But a raw cut alone
 * does not bound the result: escaping expands, and "&" becomes five
 * characters, so a post dense in "&", "<" and ">" can blow a fixed safety
 * margin. So the escaped length is measured rather than estimated, and the
 * raw budget is pulled in until it actually fits. Each pass shrinks the
 * budget by at least one character, so it always terminates.
 */
function truncateEscaped(raw, maxLength) {
  if (maxLength <= 0) return "";
  let budget = maxLength;
  let escaped = escapeHtml(truncate(raw, budget));
  while (escaped.length > maxLength && budget > 0) {
    budget = Math.min(budget - 1, Math.floor((budget * maxLength) / escaped.length));
    escaped = escapeHtml(truncate(raw, budget));
  }
  return escaped;
}

/**
 * One captured X post, as it should read in Telegram.
 *
 * The body is escaped rather than run through formatForTelegram(): an X post
 * is somebody else's prose, and its "**" is two asterisks they typed, not
 * markup we should promote to bold.
 *
 * `maxLength` differs by delivery — a caption on a photo has a fraction of a
 * message's budget. The heading and the permalink are measured after escaping
 * and subtracted from the budget, so the body is the only part that can be
 * cut: a post is still worth reading truncated, and worth nothing at all
 * without the link back to it.
 */
function formatXPost({ handle, text, url } = {}, { maxLength = MAX_MSG_LEN } = {}) {
  const link = String(url || "").trim();
  const footer = link ? `\n\n${escapeHtml(link)}` : "";
  const heading = handle ? `\u{1D54F} <b>@${escapeHtml(String(handle).replace(/^@+/, ""))}</b>\n\n` : "";
  // Ordered by what a reader loses least by losing: the body can be cut, the
  // heading dropped, and only a budget too small for the permalink itself —
  // which no real Telegram limit is — forces a blind slice.
  const header = heading.length + footer.length <= maxLength ? heading : "";
  const body = truncateEscaped(String(text || "").trim(), Math.max(0, maxLength - header.length - footer.length));
  const message = (header + body + footer).trim();
  // Only reachable if the permalink alone outruns the budget, which no real
  // Telegram limit does. Blind-slicing there would cut an escaped entity in
  // half and get the message rejected, so it reports "nothing to send"
  // instead and the caller refuses it outright.
  return message.length <= maxLength ? message : "";
}

function dashboardLink(baseUrl, path) {
  if (!baseUrl) return null;
  return `${String(baseUrl).replace(/\/+$/, "")}${path}?view=alpha`;
}

// The screener's LONG / SHORT / FLAT is a directional bias — six indicator
// checks agreeing — not an entry trigger, and "Bias: LONG" in a phone
// notification reads as an instruction. The alert says what the dashboards
// say; the wire values, the bot's state and the trade bridge are unchanged.
//
// The map is the dashboards' own, so an alert and the page it links to can
// never disagree about a signal. The fallback is deliberately not theirs: a
// value this bot has never seen is shown as itself rather than called
// NEUTRAL, because an unrecognised transition is not a flat market.
const { BIAS_LABELS: ALERT_BIAS_LABELS } = require("./screener-projections");

function alertBiasLabel(signal) {
  return ALERT_BIAS_LABELS[signal] || String(signal || "NEUTRAL");
}

function formatSignalAlert(transition, actions) {
  const action = actionForTransition(actions, transition);
  const pattern = patternLabel(transition);
  const price = formatPrice(transition.price);
  const score = transition.score != null ? `${transition.score}%` : "n/a";
  const trend = transition.trendRegime || "MIXED";
  const evidence = evidenceLines(transition).join("; ") || "Confluence flip";
  const verdict = action
    ? `${groupSafeStatus(action.status)}: ${groupSafeReason(action.reason)}`
    : "WATCH: Trading Lab verdict pending";
  const decision = action && action.decision ? `Checklist: ${action.decision}` : null;
  const confidence = action && action.confidenceScore != null ? `Confidence: ${action.confidenceScore}` : null;

  return [
    `<b>SIGNAL</b> | <b>${escapeHtml(transition.symbol)}</b> ${escapeHtml(transition.interval)} | ${escapeHtml(pattern)}`,
    `Bias: <b>${escapeHtml(alertBiasLabel(transition.to))}</b>${price ? ` near ${escapeHtml(price)}` : ""} (${escapeHtml(score)})`,
    `Regime: ${escapeHtml(trend)}`,
    `Evidence: ${escapeHtml(evidence)}`,
    decision || confidence ? [decision, confidence].filter(Boolean).join(" | ") : null,
    `Verdict: ${truncateEscaped(verdict, 600)}`,
  ].filter(Boolean).join("\n");
}

function batchAlertRows(title, rows, view) {
  const header = `${title}\n\n`;
  const link = view ? escapeHtml(view) : "";
  const footer = link && link.length <= 1000 ? `\n\nVisit: ${link}` : "";
  const messages = [];
  let batch = "";
  for (const row of rows) {
    const joined = batch ? `${batch}\n\n${row}` : row;
    if (batch && header.length + joined.length + footer.length > MAX_MSG_LEN) {
      messages.push(header + batch + footer);
      batch = row;
    } else {
      batch = joined;
    }
  }
  if (batch) messages.push(header + batch + footer);
  return messages;
}

function formatPatternAlert(event) {
  const bullish = event.bias === "bullish";
  const direction = bullish ? "bullish" : "bearish";
  const emoji = bullish ? "🟢" : "🔴";
  const closeTime = Number.isFinite(event.candleCloseTime)
    ? `Candle close: ${new Date(event.candleCloseTime).toISOString().slice(0, 16).replace("T", " ")} UTC`
    : null;
  const header = `${emoji} <b>WATCH</b> | <b>${escapeHtml(event.symbol)}</b> ${escapeHtml(event.interval)} | ${escapeHtml(event.name)}`;
  if (event.kind === "breakout") {
    const boundary = bullish ? "above the upper" : "below the lower";
    return [
      `${header} breakout`,
      // The score grades the shape's geometry; the backtest found it does not
      // predict the outcome, so it must not read like a confidence figure.
      `Bias: ${bullish ? "Bullish" : "Bearish"} watch${Number.isFinite(event.score) ? ` (shape score ${event.score}/100, not a probability)` : ""}`,
      `Evidence: candle closed ${boundary} trendline`,
      closeTime,
      "Verdict: watch for confirmation",
    ].filter(Boolean).join("\n");
  }
  const context = event.name.startsWith("Hidden") ? "continuation" : "reversal";
  return [
    `${header} divergence`,
    `Bias: ${direction} ${context} watch`,
    "Evidence: confirmed RSI pivot pair",
    closeTime,
    "Verdict: watch for structure confirmation",
  ].filter(Boolean).join("\n");
}

function truncateWords(text, maxWords) {
  const source = String(text || "");
  if (maxWords <= 0) return "";
  let count = 0;
  let end = 0;
  const wordPattern = /\S+/g;
  let match;
  while ((match = wordPattern.exec(source))) {
    count += 1;
    if (count === maxWords) {
      end = wordPattern.lastIndex;
      break;
    }
  }
  if (count < maxWords || !wordPattern.exec(source)) return source;
  return source.slice(0, end).trimEnd();
}

// A chat target is either a plain chat id ("-1001841650798") or a chat id
// plus a forum "topic" thread within it ("-1001841650798:6297"). Accepting
// both a raw string and an already-parsed {chatId, threadId} object keeps
// this tolerant of how config/env.js hands the list over.
function normalizeTarget(entry) {
  if (entry && typeof entry === "object") return entry;
  const [chatId, threadId] = String(entry || "").split(":").map((part) => part.trim());
  return threadId ? { chatId, threadId } : { chatId };
}

// Repair the common paste mistakes that produce a 404 from Telegram: a
// leading "bot" copied from the API URL path, surrounding quotes, and stray
// whitespace/newlines. A real token always starts with the numeric bot id,
// so stripping a "bot" prefix can never break a valid token.
function sanitizeBotToken(raw) {
  return String(raw || "")
    .trim()
    .replace(/^["']|["']$/g, "")
    .replace(/^bot/i, "")
    .trim();
}

// A definite refusal from the Bot API (4xx other than rate limiting), as
// opposed to a transport failure whose outcome is unknown.
function isTelegramRejection(err) {
  const status = err && err.telegramStatus;
  return Number.isInteger(status) && status >= 400 && status < 500 && status !== 429;
}

class TelegramService {
  constructor({ botToken, chatIds, dashboardUrl = "" }) {
    this._botToken = sanitizeBotToken(botToken);
    this._chatIds = (chatIds || []).map(normalizeTarget);
    this._dashboardUrl = String(dashboardUrl || "").replace(/\/+$/, "");
  }

  get configured() {
    return !!(this._botToken && this._chatIds.length);
  }

  async _send(target, text, { parseMode = "HTML", signal } = {}) {
    const url = `${TELEGRAM_API}/bot${this._botToken}/sendMessage`;
    const body = {
      chat_id: target.chatId,
      text: truncate(text, MAX_MSG_LEN),
      disable_web_page_preview: true,
    };
    // Plain text skips parse_mode entirely: an unescaped "<" in a pasted
    // headline would otherwise make Telegram reject the whole message.
    if (parseMode) body.parse_mode = parseMode;
    if (target.threadId) body.message_thread_id = Number(target.threadId);
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
    if (!res.ok) {
      const responseBody = await res.text();
      let detail;
      try { detail = JSON.parse(responseBody); } catch { /* proxy may return HTML */ }
      throw this._sendError(res.status, responseBody, detail?.parameters?.retry_after);
    }
    const data = await res.json();
    if (data?.ok === false) {
      throw this._sendError(data.error_code || res.status, data.description || "", data.parameters?.retry_after);
    }
    return data;
  }

  _sendError(status, detail, retryAfterSeconds) {
    const error = createServiceError(`Telegram sendMessage failed (${status}): ${detail.slice(0, 300)}`, 502);
    error.telegramStatus = status;
    error.retryAfterMs = Number(retryAfterSeconds) * 1000;
    return error;
  }

  async _sendToAll(text) {
    for (const target of this._chatIds) {
      await this._send(target, text);
    }
  }

  /**
   * Like _sendToAll, but attempts every configured target and reports each
   * outcome instead of aborting on the first failure. Used by postReport so
   * a broadcast that reaches two channels out of three is recorded as a
   * partial delivery — with the Telegram message IDs that did land — rather
   * than vanishing behind a single thrown error.
   *
   * _sendToAll keeps its throw-on-first-failure behavior for the alert paths,
   * which have no receipt to attach a partial result to.
   */
  async _sendToAllSettled(text, options, targets = this._chatIds) {
    const results = [];
    for (const target of targets.map(normalizeTarget)) {
      const base = {
        channel: "telegram",
        chatId: String(target.chatId),
        threadId: target.threadId ? String(target.threadId) : null,
      };
      try {
        // A post with a picture goes as a photo with the message as its
        // caption, so the card the reader sees in Telegram is the card they
        // saw on the dashboard. Both calls answer with the same
        // {result:{message_id}} shape, so the receipt below is unaffected.
        let response;
        let photoDropped = null;
        if (options && options.photoUrl) {
          try {
            response = await this._sendPhoto(target, options.photoUrl, text);
          } catch (photoErr) {
            // Telegram refused the photo itself (a group that forbids media,
            // a picture it could not fetch). The post is still worth sending
            // as text. Only a definite 4xx answer falls back: a network error
            // may have delivered, and a second send would duplicate it. If
            // the text send fails too, its error is the one reported.
            if (!isTelegramRejection(photoErr)) throw photoErr;
            response = await this._send(target, text, options);
            photoDropped = photoErr.message;
          }
        } else {
          response = await this._send(target, text, options);
        }
        results.push({
          ...base,
          ...(photoDropped ? { photoDropped } : {}),
          status: "posted",
          messageId: response && response.result && response.result.message_id != null
            ? String(response.result.message_id)
            : null,
          error: null,
        });
      } catch (err) {
        results.push({ ...base, status: "failed", messageId: null, error: err.message });
      }
    }
    return results;
  }

  async _sendPhoto(target, photoUrl, caption) {
    const url = `${TELEGRAM_API}/bot${this._botToken}/sendPhoto`;
    const body = {
      chat_id: target.chatId,
      photo: photoUrl,
      caption,
      parse_mode: "HTML",
    };
    if (target.threadId) body.message_thread_id = Number(target.threadId);
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const responseBody = await res.text();
      const error = createServiceError(`Telegram sendPhoto failed (${res.status}): ${responseBody.slice(0, 300)}`, 502);
      error.telegramStatus = res.status;
      throw error;
    }
    return res.json();
  }

  async _sendPhotoToAll(photoUrl, caption) {
    for (const target of this._chatIds) {
      await this._sendPhoto(target, photoUrl, caption);
    }
  }

  /**
   * Read pending updates for this bot.
   *
   * Only one consumer may poll a given bot token at a time — Telegram answers
   * a second one with 409 Conflict — so this is safe here precisely because
   * the dashboard's bot is otherwise send-only. The caller surfaces a 409 as
   * a configuration problem rather than retrying into it.
   */
  async getUpdates({ offset, limit = 100, allowedUpdates = ["channel_post", "message"] } = {}) {
    if (!this._botToken) throw createServiceError("Telegram bot token is not configured", 400);
    const url = `${TELEGRAM_API}/bot${this._botToken}/getUpdates`;
    const body = {
      limit,
      timeout: 0,
      allowed_updates: allowedUpdates,
    };
    if (Number.isFinite(offset)) body.offset = offset;

    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const responseBody = await res.text();
      throw createServiceError(`Telegram getUpdates failed (${res.status}): ${responseBody.slice(0, 300)}`, res.status);
    }
    const payload = await res.json();
    return Array.isArray(payload.result) ? payload.result : [];
  }

  /**
   * Send an arbitrary broadcast body to every configured chat and report each
   * outcome, including the Telegram message id.
   *
   * This exists because Telegram never returns a bot's own outgoing messages
   * through getUpdates — the channel watch is structurally blind to anything
   * this bot sends. A path that sends through this bot therefore has to record
   * its own receipt, and the only trustworthy moment to do that is here, from
   * the real sendMessage response.
   */
  async postText(text, { parseMode = "HTML", targets = null } = {}) {
    const body = String(text || "").trim();
    if (!body) throw createServiceError("Nothing to send: text is empty", 400);
    return this._postPreformatted(parseMode === "HTML" ? formatForTelegram(body) : body, { parseMode, targets });
  }

  /**
   * Broadcast one captured X post to an explicit list of destinations.
   *
   * Unlike every other sender here, the targets are the point: they are the
   * channels a reader ticked for this post, so they are never widened to the
   * configured chat list. An empty selection is refused rather than quietly
   * treated as "all", which is the one mistake this path must not make.
   *
   * `configured` is not the gate either — it requires TELEGRAM_CHAT_IDS, and a
   * deploy can legitimately configure X_BROADCAST_CHANNELS alone. A bot token
   * and somewhere to send it are the real requirements.
   */
  async postXPost(post, { targets = null } = {}) {
    if (!this._botToken) throw createServiceError("Telegram bot token is not configured", 400);
    const destinations = (targets || []).map(normalizeTarget).filter((target) => target && target.chatId);
    if (!destinations.length) throw createServiceError("Select at least one channel to broadcast to", 400);

    const photoUrl = String((post && post.image) || "").trim() || null;
    const message = formatXPost(post, { maxLength: photoUrl ? MAX_CAPTION_LEN : MAX_MSG_LEN });
    if (!message) throw createServiceError("Nothing to send: the post has no text or link", 400);

    const results = await this._sendToAllSettled(message, { parseMode: "HTML", photoUrl }, destinations);
    const posted = results.filter((result) => result.status === "posted").length;

    // Same contract as _postPreformatted: nothing landing anywhere is an
    // error, a partial delivery is a result the caller reports per channel.
    if (posted === 0) {
      const error = createServiceError(
        `Telegram send failed for all ${results.length} destination(s): ${results[0].error || "unknown error"}`,
        502,
      );
      error.destinations = results;
      throw error;
    }
    return { destinations: results, posted, failed: results.length - posted };
  }

  /**
   * Send a message whose markup is already final.
   *
   * formatForTelegram() escapes `&`, `<` and `>`, so it is not idempotent:
   * running it over its own output turns `&amp;` into `&amp;amp;` and eats any
   * HTML tag the caller added deliberately. Callers that assemble their own
   * markup — a heading around a formatted body — therefore need a way in that
   * does not format again, rather than formatting twice and shipping a message
   * with a literal `&lt;b&gt;` in it.
   */
  async _postPreformatted(message, { parseMode = "HTML", targets = null } = {}) {
    if (!this.configured) throw createServiceError("Telegram is not configured", 400);

    const destinations = await this._sendToAllSettled(message, { parseMode }, targets || this._chatIds);
    const posted = destinations.filter((d) => d.status === "posted").length;

    // Nothing landed anywhere: same contract as postReport — a total failure
    // is an error, a partial one is a result the caller records.
    if (destinations.length && posted === 0) {
      const error = createServiceError(
        `Telegram send failed for all ${destinations.length} destination(s): ${destinations[0].error || "unknown error"}`,
        502,
      );
      error.destinations = destinations;
      throw error;
    }
    return { destinations, posted, failed: destinations.length - posted };
  }

  /**
   * Send one Daily Reporter section as its own categorized broadcast.
   *
   * This replaces the old aggregate postReport(), which merged every
   * sections into one result set spanning every configured chat. That shape
   * could not express what the ledger now has to record: which destinations
   * received *this category*. Merging across sections meant a receipt naming
   * channels that a given category never reached, and a category identity that
   * existed only in the message heading.
   *
   * Routing is resolved by the caller and passed as `targets`, so the reporter
   * and the ledger share one destination table rather than each keeping a copy.
   */
  async postReportSection({ newsType, text, date = "", targets = null }) {
    const headings = {
      Geopolitics: ["🌍", "GEOPOLITICS TOP 10"],
      Crypto: ["₿", "CRYPTO TOP 10"],
      Stock: ["📈", "STOCKS TOP 10"],
      Economics: ["🏦", "ECONOMICS TOP 10"],
    };
    const heading = headings[newsType];
    if (!heading) throw createServiceError("Reporter newsType must be Geopolitics, Economics, Stock, or Crypto", 400);
    // Sources stay in the generation log and the ledger receipt; in the chat
    // they bury the stories, so the posted copy leaves them out.
    const body = stripCitations(text);
    if (!body) throw createServiceError("Nothing to send: text is empty", 400);

    // The heading is markup we wrote; only the model's section body is escaped.
    const header = `<b>${heading[0]} ${heading[1]}</b>\n🗓️ ${escapeHtml(date)}\n\n`;
    const link = this._dashboardUrl ? `: ${this._dashboardUrl}/briefings/${REPORT_DESKS[newsType]}` : ".";
    const fitted = fitReportBody(body, {
      budget: MAX_MSG_LEN - header.length,
      more: `➕ The full brief is on the dashboard${link}`,
    });
    const message = `${header}${formatForTelegram(fitted)}`;
    return this._postPreformatted(message, { targets });
  }

  async postAIAnalysis(result) {
    if (!this.configured) return;

    const verdictEmoji = { BUY: "🟢", SELL: "🔴", HOLD: "🟡" }[result.verdict] || "⚪";
    const header = `${verdictEmoji} <b>${escapeHtml(result.label || result.symbol || "")}</b> · ${escapeHtml(
      result.interval || "",
    )} — <b>${escapeHtml(result.verdict || "NO CALL")}</b>\n\n`;

    // Truncate the *raw* analysis text before converting it to HTML, not
    // after: slicing an already-tagged string (e.g. "...<b>Vol") can cut a
    // tag in half, which makes Telegram's parse_mode=HTML reject the whole
    // message with "can't parse entities" and silently drop the broadcast.
    const maxLen = result.chartUrl ? MAX_CAPTION_LEN : MAX_MSG_LEN;
    const budget = Math.max(0, maxLen - CAPTION_SAFETY_MARGIN - header.length);
    const headerWordCount = countWords(header);
    const bodyWordLimit = Math.max(0, AI_ANALYSIS_TELEGRAM_WORD_LIMIT - headerWordCount);
    const body = formatForTelegram(truncate(truncateWords(result.analysis || "", bodyWordLimit), budget));
    const message = header + body;

    if (result.chartUrl) {
      await this._sendPhotoToAll(result.chartUrl, message);
    } else {
      await this._sendToAll(message);
    }
  }

  alertDeliveries(messages) {
    if (!this.configured) return [];
    const targets = new Map(this._chatIds.map((target) => [this._alertTargetKey(target), target]));
    return Array.from(targets.keys()).flatMap((targetKey) => messages.map((text) => ({ targetKey, text })));
  }

  _alertTargetKey({ chatId, threadId }) {
    return threadId ? `${chatId}:${threadId}` : String(chatId);
  }

  async sendAlertDelivery({ targetKey, text }) {
    const target = this._chatIds.find((entry) => this._alertTargetKey(entry) === targetKey);
    if (!this.configured || !target) return false;
    const response = await this._send(target, text, { signal: AbortSignal.timeout(10_000) });
    if (response?.ok !== true) throw new Error("Telegram did not confirm alert delivery");
    return true;
  }

  signalAlertMessages(transitions, tradeActions = []) {
    return batchAlertRows("⚡ <b>ALPHA TEAM SIGNALS</b>",
      transitions.map((transition) => formatSignalAlert(transition, tradeActions)),
      dashboardLink(this._dashboardUrl, "/directional-bias.html"));
  }

  patternAlertMessages(events) {
    return batchAlertRows("📈 <b>PATTERN SCANNER</b>", events.map(formatPatternAlert),
      dashboardLink(this._dashboardUrl, "/pattern-scanner.html"));
  }

  async postSignalAlerts(transitions, tradeActions = []) {
    for (const delivery of this.alertDeliveries(this.signalAlertMessages(transitions, tradeActions))) {
      await this.sendAlertDelivery(delivery);
    }
  }

  async postPatternAlerts(events) {
    for (const delivery of this.alertDeliveries(this.patternAlertMessages(events))) {
      await this.sendAlertDelivery(delivery);
    }
  }

  /**
   * Read-only health report: verifies the token against getMe and each
   * configured chat against getChat, so a misconfigured deploy can be
   * debugged from /api/telegram/diagnose without reading server logs.
   * Never sends a message and never reveals the token secret — only the
   * public bot-id prefix and length, enough to spot a paste error.
   */
  async diagnose() {
    const report = {
      tokenPresent: Boolean(this._botToken),
      // The part before ":" is the public bot id (visible in getMe anyway);
      // exposing it plus the total length helps spot truncation or swaps.
      tokenBotId: this._botToken.split(":")[0] || null,
      tokenLength: this._botToken.length,
      targets: [],
    };

    if (!this._botToken) {
      report.tokenValid = false;
      report.tokenError = "TELEGRAM_BOT_TOKEN is not set";
      return report;
    }

    try {
      const res = await fetch(`${TELEGRAM_API}/bot${this._botToken}/getMe`);
      const data = await res.json().catch(() => null);
      report.tokenValid = Boolean(res.ok && data?.ok);
      if (report.tokenValid) {
        report.bot = { id: data.result.id, username: data.result.username };
      } else {
        report.tokenError = data?.description || `getMe HTTP ${res.status}`;
      }
    } catch (err) {
      report.tokenValid = false;
      report.tokenError = err.message;
    }

    for (const target of this._chatIds) {
      const info = { chatId: target.chatId, threadId: target.threadId || null };
      if (report.tokenValid) {
        try {
          const res = await fetch(
            `${TELEGRAM_API}/bot${this._botToken}/getChat?chat_id=${encodeURIComponent(target.chatId)}`,
          );
          const data = await res.json().catch(() => null);
          info.ok = Boolean(res.ok && data?.ok);
          if (info.ok) {
            info.title = data.result?.title || null;
            info.isForum = Boolean(data.result?.is_forum);
          } else {
            info.error = data?.description || `getChat HTTP ${res.status}`;
          }
        } catch (err) {
          info.ok = false;
          info.error = err.message;
        }
      } else {
        info.ok = false;
        info.error = "skipped: token invalid";
      }
      report.targets.push(info);
    }

    return report;
  }

  async sendTest(target) {
    await this._send(target, "✅ <b>Market Command</b> — Telegram connection test successful.");
  }

  async testAll() {
    for (const target of this._chatIds) {
      await this.sendTest(target);
    }
  }
}

module.exports = { TelegramService, AI_ANALYSIS_TELEGRAM_WORD_LIMIT, countWords, formatXPost, stripCitations };
