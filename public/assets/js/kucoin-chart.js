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
    return [...prices.values()].sort((a, b) => a.time - b.time).slice(-1000);
  }

  // Chart settings survive reloads. Anything unknown falls back to the default.
  const STORE_KEY = "klt_chart";
  const DEFAULTS = { ema9: false, ema21: true, ema50: true, ema200: true, bb: false, volume: true, rsi: true, macd: false };
  function parsePrefs(text, intervals) {
    let saved;
    try { saved = JSON.parse(text); } catch { /* damaged: defaults */ }
    saved = saved && typeof saved === "object" ? saved : {};
    const indicators = { ...DEFAULTS };
    for (const id of Object.keys(DEFAULTS)) {
      if (typeof saved.indicators?.[id] === "boolean") indicators[id] = saved.indicators[id];
    }
    return { interval: intervals.includes(saved.interval) ? saved.interval : null, indicators };
  }

  // Stack the enabled lower panes under the price, as fractions of the chart.
  function paneLayout(on) {
    const lower = ["volume", "rsi", "macd"].filter(id => on[id]);
    const height = lower.length === 3 ? 0.15 : 0.18;
    const panes = {};
    lower.forEach((id, i) => {
      const bottom = (lower.length - 1 - i) * height;
      panes[id] = { top: 1 - bottom - height + 0.02, bottom };
    });
    return { price: { top: 0.06, bottom: lower.length * height + 0.03 }, panes };
  }
  if (typeof module !== "undefined") {
    module.exports = { candles, mergeBars, parsePrefs, paneLayout };
    return;
  }
  const L = window.LightweightCharts;
  if (!L) return;
  const byId = id => document.getElementById("klt-" + id);
  const chart = L.createChart(byId("price-plot"), {
    autoSize: true, layout: { background: { color: "#0b111d" }, textColor: "#9baec5", fontSize: 11 },
    watermark: { visible: true, color: "rgba(155,174,197,0.09)", fontSize: 44, text: "" },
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
  const number = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 });
  const picker = byId("interval");

  const I = window.ChartIndicators;
  let stored = null;
  try { stored = localStorage.getItem(STORE_KEY); } catch { /* storage unavailable */ }
  const prefs = parsePrefs(stored, [...picker.options].map(o => o.value));
  if (prefs.interval) picker.value = prefs.interval;
  const enabled = prefs.indicators;
  function savePrefs() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify({ interval: picker.value, indicators: enabled })); } catch { /* not saved */ }
  }

  const quiet = { priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false };
  const line = (color, extra) => chart.addLineSeries({ ...quiet, color, lineWidth: 1, ...extra });
  const ema = (length, color) => ({
    label: "EMA " + length, needs: length, color,
    series: [line(color, { lineWidth: length === 200 ? 2 : 1 })],
    calc: closes => [I.ema(closes, length)],
  });
  const rsiScale = {
    priceScaleId: "rsi",
    autoscaleInfoProvider: () => ({ priceRange: { minValue: 10, maxValue: 90 } }),
  };
  const macdScale = { priceScaleId: "macd" };
  const studies = {
    ema9: ema(9, "#4da3ff"), ema21: ema(21, "#f5c542"), ema50: ema(50, "#ff8f4d"), ema200: ema(200, "#c792ff"),
    bb: {
      label: "BB 20, 2", needs: 20, color: "#5fc3d9",
      series: [line("#5fc3d9"), line("#5fc3d988", { lineStyle: L.LineStyle.Dashed }), line("#5fc3d9")],
      calc(closes) { const b = I.bollinger(closes); return [b.upper, b.middle, b.lower]; },
    },
    rsi: {
      label: "RSI 14", needs: 15, color: "#a58cf7", digits: 1,
      series: [line("#a58cf7", rsiScale)],
      calc: closes => [I.rsi(closes)],
    },
    macd: {
      label: "MACD 12, 26, 9", needs: 34, color: "#4da3ff",
      series: [
        chart.addHistogramSeries({ ...quiet, ...macdScale }),
        line("#4da3ff", macdScale), line("#ff8f4d", macdScale),
      ],
      calc(closes) { const m = I.macd(closes); return [m.histogram, m.line, m.signal]; },
      colors: value => value >= 0 ? "#25c7a199" : "#f2637899",
    },
  };
  for (const level of [30, 70]) {
    studies.rsi.series[0].createPriceLine({ price: level, color: "#52627a", lineWidth: 1, lineStyle: L.LineStyle.Dotted, axisLabelVisible: false });
  }

  function applyIndicators() {
    const { price: margins, panes } = paneLayout(enabled);
    price.priceScale().applyOptions({ scaleMargins: margins });
    if (panes.volume) total.priceScale().applyOptions({ scaleMargins: panes.volume });
    for (const s of [total, buy]) s.applyOptions({ visible: enabled.volume });
    for (const [id, study] of Object.entries(studies)) {
      if (panes[id]) study.series[0].priceScale().applyOptions({ scaleMargins: panes[id] });
      for (const s of study.series) s.applyOptions({ visible: enabled[id] });
    }
    byId("price-plot").dataset.panes = ["rsi", "macd"].filter(id => enabled[id]).length;
    drawIndicators();
  }

  function drawIndicators() {
    const closes = bars.map(b => b.close);
    for (const [id, study] of Object.entries(studies)) {
      study.values = enabled[id] ? study.calc(closes) : [];
      study.series.forEach((s, n) => s.setData((study.values[n] || []).flatMap((value, i) => value == null ? [] :
        [{ time: bars[i].time, value, ...(n === 0 && study.colors ? { color: study.colors(value) } : {}) }])));
    }
  }

  function indicatorLegend(index) {
    const target = byId("indicator-legend");
    target.textContent = "";
    if (!bars.length) return;
    for (const [id, study] of Object.entries(studies)) {
      if (!enabled[id]) continue;
      const item = document.createElement("span");
      item.style.color = study.color;
      const values = study.values.map(list => list[index]).filter(v => v != null);
      item.textContent = study.label + "  " + (values.length ? values.map(v => v.toFixed(study.digits ?? precision)).join(" / ") :
        bars.length < study.needs ? "needs " + study.needs + " candles (" + bars.length + " so far)" : "—");
      target.append(item);
    }
  }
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
    let index = bars.findIndex(row => row.time === hover);
    if (index < 0) index = bars.length - 1;
    const b = bars[index];
    indicatorLegend(index);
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
      chart.applyOptions({ watermark: { text: instrument ? instrument.symbol + ", " + interval : "" } });
      byId("price-title").textContent = instrument ? instrument.symbol + " · KuCoin " + instrument.marketType : "KuCoin · Waiting for trades";
      chart.timeScale().applyOptions({ secondsVisible: Boolean(seconds), timeVisible: !/[DWM]$/.test(interval) });
      loadHistory(instrument, interval);
    }
    bars = seconds ? candles(minutes, trades, seconds) : mergeBars(history, minutes, interval);
    price.setData(bars);
    const observed = bars.filter(b => b.buy != null);
    total.setData(observed.map(b => ({ time: b.time, value: b.buy + b.sell })));
    buy.setData(observed.map(b => ({ time: b.time, value: b.buy })));
    drawIndicators();
    if (reset) chart.timeScale().resetTimeScale();
    legend();
  }
  chart.subscribeCrosshairMove(e => { hover = e.time; legend(); });
  byId("fit").onclick = () => chart.timeScale().fitContent();
  picker.onchange = () => { savePrefs(); if (last) update(...last); };

  const menu = byId("indicators");
  for (const box of menu.querySelectorAll("[data-indicator]")) {
    box.checked = enabled[box.dataset.indicator];
    box.onchange = () => {
      enabled[box.dataset.indicator] = box.checked;
      savePrefs();
      applyIndicators();
      legend();
    };
  }
  document.addEventListener("pointerdown", e => { if (!menu.contains(e.target)) menu.open = false; });

  // The CSS overlay works everywhere, including iPhone Safari, which has no
  // element fullscreen. Where the browser supports it, its own chrome goes too.
  const card = byId("price-card"), full = byId("full");
  function setFull(on) {
    card.classList.toggle("is-full", on);
    document.documentElement.classList.toggle("klt-chart-full", on);
    full.setAttribute("aria-pressed", String(on));
    full.textContent = on ? "✕ Exit" : "⛶ Full screen";
    chart.applyOptions({ layout: { background: { color: on ? "#000000" : "#0b111d" } } });
    if (on) {
      card.requestFullscreen?.().then(() => {
        if (!card.classList.contains("is-full")) return document.exitFullscreen();
      }).catch(() => { /* the overlay already fills the page */ });
    } else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  }
  full.onclick = () => setFull(!card.classList.contains("is-full"));
  document.addEventListener("fullscreenchange", () => {
    if (!document.fullscreenElement && card.classList.contains("is-full")) setFull(false);
  });
  document.addEventListener("keydown", e => {
    if (e.key !== "Escape") return;
    if (menu.open) menu.open = false;
    else if (card.classList.contains("is-full")) setFull(false);
  });
  applyIndicators();
  window.KucoinChart = { update };
})();
