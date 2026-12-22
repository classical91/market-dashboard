// An independent session, only activated after a validated KuCoin execution.
// No credentials, server URLs or arbitrary subscription messages enter here.
window.KucoinDirect = function (instrument, handlers) {
  "use strict";
  const marketType = instrument.marketType;
  const feed = "direct:" + instrument.symbol;
  let socket, ping, flush, stopped = false;
  let timeout = setTimeout(fail, 20000);
  function close() {
    stopped = true;
    clearTimeout(timeout);
    clearInterval(ping);
    clearInterval(flush);
    if (socket) socket.close();
  }
  function fail() {
    if (stopped) return;
    close();
    handlers.failed();
  }
  async function start() {
    await Promise.all([
      import("/api/kucoin-live-trades/normalizer.js"),
      import("/api/kucoin-live-trades/aggregator.js"),
    ]);
    if (stopped) return;
    const { parseMessage, normalizeTrade, TRADE_TYPE_BY_MARKET } = window.KucoinNormalization;
    const agg = new window.KucoinAggregation.TradeAggregator({ feedKey: feed, instrument });
    const pending = [];
    const url = marketType === "spot" ? "wss://x-push-spot.kucoin.com" : "wss://x-push-futures.kucoin.com";
    socket = new WebSocket(url);
    socket.binaryType = "arraybuffer";
    socket.onclose = socket.onerror = fail;
    let lastFrame = Date.now(), lastTradeAt = null;
    const status = () => ({
      feed, state: "live", lastTradeAt, serverTime: Date.now(),
      message: "Direct KuCoin stream · browser session",
    });
    socket.onmessage = event => {
      if (stopped) return;
      lastFrame = Date.now();
      const msg = parseMessage(event.data);
      if (msg.kind === "welcome" && !ping) {
        socket.send(JSON.stringify({ id: "trade1", action: "subscribe", channel: "trade",
          symbol: instrument.symbol, tradeType: TRADE_TYPE_BY_MARKET[marketType] }));
        ping = setInterval(() => {
          if (socket.readyState !== WebSocket.OPEN || Date.now() - lastFrame > 45000) return fail();
          socket.send(JSON.stringify({ id: String(Date.now()), op: "ping", timestamp: Date.now() }));
        }, Math.min(18000, Math.max(1000, msg.pingInterval || 18000)));
      }
      if (msg.kind === "error" || (msg.kind === "ack" && !msg.ok)) return fail();
      if (msg.kind !== "trade" || msg.marketType !== marketType) return;
      const result = normalizeTrade(msg.data, { instrument, marketType, pushTimeNs: msg.pushTimeNs });
      if (!result.ok || !agg.add(result.trade)) return;
      lastTradeAt = Date.now();
      if (!flush) {
        clearTimeout(timeout);
        agg.markSubscribed();
        handlers.ready({ feed, instrument, status: status(), ...agg.snapshot() });
        flush = setInterval(() => {
          if (Date.now() - lastTradeAt > 90000) return fail();
          handlers.batch({ feed, status: status(), trades: pending.splice(0), stats: agg.stats(),
            minutes: agg.minuteSeries().slice(-2) });
        }, 500);
      } else {
        pending.push(result.trade);
        if (pending.length > 5000) pending.shift();
      }
    };
  }
  start().catch(fail);
  return { close };
};
