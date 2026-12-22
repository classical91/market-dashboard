(function () {
  "use strict";
  // The short interval uses only the buffered tape. One-minute bars come
  // from the longer aggregator history so high-volume minutes aren't truncated.
  function candles(minutes, trades, seconds) {
    if (seconds === 60) return minutes.slice(-60).map(m => ({
      time: m.t / 1000, open: m.open, high: m.high, low: m.low, close: m.close,
      buy: m.buyNotional, sell: m.sellNotional,
    }));
    const byTime = new Map();
    const ordered = trades.slice().reverse().sort((a, b) => a.exchangeTimeMs - b.exchangeTimeMs);
    for (const trade of ordered) {
      const time = Math.floor(trade.exchangeTimeMs / (seconds * 1000)) * seconds;
      const p = trade.price;
      const bar = byTime.get(time) || { time, open: p, high: p, low: p, buy: 0, sell: 0 };
      bar.close = p;
      bar.high = Math.max(bar.high, p);
      bar.low = Math.min(bar.low, p);
      if (trade.sideVerified && trade.notional != null) bar[trade.side] += trade.notional;
      byTime.set(time, bar);
    }
    return [...byTime.values()].slice(-360);
  }
  const { bounds } = typeof module !== "undefined" ? require("./market-timeframes") : window.MarketTimeframes;

  function mergeBars(history, minutes, interval) {
    const prices = new Map(history.map(b => [b.time, { ...b }]));
    for (const m of minutes) {
      const time = bounds(m.t, interval)[0] / 1000;
      const b = prices.get(time) || { time, open: m.open, high: m.high, low: m.low };
      b.high = Math.max(b.high, m.high);
      b.low = Math.min(b.low, m.low);
      b.close = m.close;
      b.buy = (b.buy || 0) + m.buyNotional;
      b.sell = (b.sell || 0) + m.sellNotional;
      prices.set(time, b);
    }
    return [...prices.values()].sort((a, b) => a.time - b.time).slice(-300);
  }
  if (typeof module !== "undefined") {
    module.exports = { candles, mergeBars };
    return;
  }
  const L = window.LightweightCharts;
  if (!L) return;
  const byId = id => document.getElementById("klt-" + id);
  const chart = L.createChart(byId("price-plot"), {
    autoSize: true, layout: { background: { color: "#0b111d" }, textColor: "#9baec5", fontSize: 11 },
    grid: { vertLines: { color: "#192436" }, horzLines: { color: "#192436" } },
    rightPriceScale: { scaleMargins: { top: 0.1, bottom: 0.28 }, borderColor: "#253145" },
    timeScale: { timeVisible: true, secondsVisible: true, rightOffset: 4, barSpacing: 10 },
    crosshair: { mode: L.CrosshairMode.Normal },
  });
  const price = chart.addCandlestickSeries({
    upColor: "#25c7a1", downColor: "#f26378", wickUpColor: "#25c7a1", wickDownColor: "#f26378", borderVisible: false,
  });
  const options = { priceScaleId: "volume", priceLineVisible: false, lastValueVisible: false };
  const total = chart.addHistogramSeries({ ...options, color: "#dd5d73" });
  const buy = chart.addHistogramSeries({ ...options, color: "#1dba97" });
  total.priceScale().applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
  const number = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 });
  const picker = byId("interval");
  let last, bars = [], key, hover, precision = 2, history = [], controller;
  async function loadHistory(instrument, interval) {
    controller?.abort();
    history = [];
    const label = byId("history");
    if (!instrument || interval.endsWith("s")) {
      label.textContent = "Observed executions";
      return;
    }
    label.textContent = "Loading KuCoin history…";
    controller = new AbortController();
    const { signal } = controller;
    const query = new URLSearchParams({ market: instrument.marketType, asset: instrument.asset, interval });
    try {
      const response = await fetch("/api/kucoin-live-trades/candles?" + query, { signal });
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (signal.aborted) return;
      if (!data.bars?.length) throw new Error();
      history = data.bars;
      label.textContent = "KuCoin history + observed executions";
      update(...last);
      if (bars.length < 90) chart.timeScale().fitContent();
      else chart.timeScale().resetTimeScale();
    } catch {
      if (!signal.aborted) label.textContent = "History unavailable · session candles only";
    }
  }
  function legend() {
    const b = bars.find(row => row.time === hover) || bars.at(-1);
    byId("price-legend").textContent = b ?
      ["open", "high", "low", "close"].map(k => k[0].toUpperCase() + " " + b[k].toFixed(precision)).join("  ") +
        (b.buy == null ? "   Historical price" : "   Buy " + number.format(b.buy) + " / Sell " + number.format(b.sell)) :
      "Candles start with the first execution in this session.";
  }
  function update(instrument, minutes, trades, session) {
    last = [instrument, minutes, trades, session];
    const interval = picker.value;
    const seconds = interval.endsWith("s") ? parseInt(interval, 10) : 0;
    const next = [instrument?.symbol, session?.id, interval].join("/");
    const reset = key !== next;
    key = next;
    if (reset) {
      const tick = Number(instrument?.tickSize) || 0.01;
      precision = Math.max(0, Math.ceil(-Math.log10(tick)));
      price.applyOptions({ priceFormat: { type: "price", precision, minMove: tick } });
      byId("price-title").textContent = instrument ? instrument.symbol + " · KuCoin " + instrument.marketType : "KuCoin · Waiting for trades";
      chart.timeScale().applyOptions({ secondsVisible: Boolean(seconds), timeVisible: !/[DWM]$/.test(interval) });
      loadHistory(instrument, interval);
    }
    bars = seconds ? candles(minutes, trades, seconds) : mergeBars(history, minutes, interval);
    price.setData(bars);
    const observed = bars.filter(b => b.buy != null);
    total.setData(observed.map(b => ({ time: b.time, value: b.buy + b.sell })));
    buy.setData(observed.map(b => ({ time: b.time, value: b.buy })));
    if (reset) chart.timeScale().resetTimeScale();
    legend();
  }
  chart.subscribeCrosshairMove(e => { hover = e.time; legend(); });
  byId("fit").onclick = () => chart.timeScale().fitContent();
  picker.onchange = () => { if (last) update(...last); };
  window.KucoinChart = { update };
})();
