(function () {
  "use strict";

  const green = "#25c7a1", red = "#f26378", violet = "#a58cf7";
  const short = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 });
  const timeOf = bar => bar.openTime / 1000;

  function candle(row) {
    return {
      openTime: row[0], open: +row[1], high: +row[2], low: +row[3], close: +row[4],
      closeTime: row[6], quoteVolume: +row[7], takerBuyQuote: +row[10],
    };
  }

  function flow(bar, previous) {
    const buy = bar.takerBuyQuote, total = bar.quoteVolume;
    if (!Number.isFinite(buy) || !Number.isFinite(total) || buy < 0 || buy > total) return {};
    return { buy, sell: total - buy, cvd: previous + 2 * buy - total };
  }

  function fills(bars, positions) {
    const byClose = new Map(bars.map(bar => [bar.closeTime, timeOf(bar)]));
    const markers = [];
    const exitBars = new Set();
    for (const position of positions) {
      const long = position.direction === "LONG";
      const entry = byClose.get(Date.parse(position.openedAt));
      if (entry != null) markers.push({
        time: entry, position: long ? "belowBar" : "aboveBar", color: long ? green : red,
        shape: long ? "arrowUp" : "arrowDown", text: long ? "L" : "S",
      });
      for (const exit of position.exits || []) {
        const time = byClose.get(Date.parse(exit.at));
        // Stack overlapping exits only in the hover detail, where each fill has a price.
        const key = position.direction + time;
        if (time == null || exitBars.has(key)) continue;
        exitBars.add(key);
        markers.push({ time, position: long ? "aboveBar" : "belowBar",
          shape: "square", color: "#ffc16b", size: 0.55 });
      }
    }
    return markers.sort((a, b) => a.time - b.time);
  }

  function liquidations(payload, market, bars) {
    if (payload.format !== "point" || !payload.columns || !Array.isArray(payload.results)) {
      throw new Error("Invalid liquidation history");
    }
    const c = payload.columns;
    const points = new Map();
    for (const row of payload.results) {
      if (!Array.isArray(row) || row[c.market] !== market) continue;
      const time = row[c.time], buy = row[c.lbuy], sell = row[c.lsell];
      if (Number.isFinite(buy) || Number.isFinite(sell)) points.set(time, { buy: buy || 0, sell: sell || 0 });
    }
    return bars.flatMap(bar => {
      const time = timeOf(bar), p = points.get(time);
      if (!p || Math.max(p.buy, p.sell) <= 0) return [];
      const buy = p.buy > p.sell;
      return [{ time, position: buy ? "aboveBar" : "belowBar", shape: "circle",
        color: "#bc96ff", value: p.buy + p.sell, size: 0.8 }];
    });
  }

  if (typeof module !== "undefined") {
    module.exports = { candle, flow, fills, liquidations };
    return;
  }

  const el = id => document.getElementById("lc-" + id);
  const symbol = document.getElementById("tl-bt-symbol");
  const interval = document.getElementById("tl-bt-interval");
  const root = document.getElementById("lab-chart");
  const L = window.LightweightCharts;
  if (!L) {
    el("message").textContent = "Chart unavailable. Backtests remain available below.";
    return;
  }

  const chart = L.createChart(el("plot"), {
    autoSize: true,
    layout: { background: { color: "#0b111d" }, textColor: "#95a6bf", fontSize: 11 },
    grid: { vertLines: { color: "#151f30" }, horzLines: { color: "#192335" } },
    rightPriceScale: { borderColor: "#253145", scaleMargins: { top: 0.07, bottom: 0.42 } },
    timeScale: { timeVisible: true, secondsVisible: false, borderColor: "#253145", rightOffset: 5 },
    crosshair: { mode: L.CrosshairMode.Normal, vertLine: { color: "#667892" }, horzLine: { color: "#667892" } },
  });
  const price = chart.addCandlestickSeries({
    upColor: green, downColor: red, wickUpColor: green, wickDownColor: red, borderVisible: false,
  });
  const hiddenAxis = { lastValueVisible: false, priceLineVisible: false, priceFormat: { type: "volume" } };
  // The buy histogram covers the bottom of total volume, leaving sells above it.
  const total = chart.addHistogramSeries({ ...hiddenAxis, priceScaleId: "volume", color: "#e15870bb" });
  const buys = chart.addHistogramSeries({ ...hiddenAxis, priceScaleId: "volume", color: "#1dba97" });
  total.priceScale().applyOptions({ scaleMargins: { top: 0.67, bottom: 0.2 } });
  const cvd = chart.addLineSeries({ ...hiddenAxis, priceScaleId: "delta", color: violet, lineWidth: 2 });
  cvd.priceScale().applyOptions({ scaleMargins: { top: 0.86, bottom: 0.02 } });

  let bars = [], lookup = new Map(), positions = [], prints = [], liqs = [];
  let entryLine;
  let marketSymbol, snapshot, replay = false, session, socket, poll, retry, hover, digits = 2;
  const pressed = id => el(id).getAttribute("aria-pressed") === "true";
  const press = (id, value) => el(id).setAttribute("aria-pressed", String(value));
  const fmt = n => n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  function status(label, live = false) {
    el("status").textContent = label;
    el("status").dataset.live = live;
  }

  function legend(bar) {
    if (!bar) return;
    const color = bar.close >= bar.open ? green : red;
    const pct = Number(((bar.close / bar.open - 1) * 100).toFixed(2));
    el("price").textContent = fmt(bar.close);
    el("change").textContent = (pct > 0 ? "+" : "") + pct.toFixed(2) + "%";
    el("price").style.color = el("change").style.color = color;
    el("ohlc").textContent = "O " + fmt(bar.open) + "   H " + fmt(bar.high) + "   L " + fmt(bar.low) + "   C " + fmt(bar.close);
    el("volume").textContent = bar.buy == null ? "Volume unavailable" : "Buy " + short.format(bar.buy) + "  /  Sell " + short.format(bar.sell);
    el("cvd").textContent = "CVD  " + (bar.cvd == null ? "—" : short.format(bar.cvd));
  }
  chart.subscribeCrosshairMove(event => {
    hover = event.time;
    const bar = lookup.get(hover);
    legend(bar || visibleBar());
    const detail = el("detail");
    detail.textContent = "";
    if (!bar) return;
    const lines = [];
    if (replay && pressed("signals")) {
      const signal = snapshot.signals?.find(item => item.at === bar.closeTime);
      if (signal) lines.push(signal.signal + " signal");
    }
    if (replay && pressed("fills")) {
      for (const trade of positions) {
        if (Date.parse(trade.openedAt) === bar.closeTime) lines.push(trade.direction + " entry " + fmt(trade.entryPrice));
        for (const exit of trade.exits || []) {
          if (Date.parse(exit.at) === bar.closeTime) lines.push(exit.reason + " " + fmt(exit.price));
        }
      }
    }
    const liq = liqs.find(item => item.time === hover);
    if (liq) lines.push("Perp liquidations " + short.format(liq.value));
    if (!replay && pressed("prints")) {
      for (const print of prints.filter(item => item.time === hover).slice(-3)) {
        lines.push((print.color === green ? "Buy " : "Sell ") + short.format(print.value) + " @ " + fmt(print.price));
      }
    }
    detail.textContent = lines.join(" · ");
    detail.style.left = event.point?.x > root.clientWidth / 2 ? "12px" : "auto";
    detail.style.right = event.point?.x > root.clientWidth / 2 ? "auto" : "78px";
  });

  function drawPrints() {
    const layer = el("bubbles");
    layer.replaceChildren();
    if (replay || !pressed("prints")) return;
    for (const print of prints) {
      const x = chart.timeScale().timeToCoordinate(print.time);
      const y = price.priceToCoordinate(print.price);
      if (x == null || y == null || x < 0 || x > chart.timeScale().width()) continue;
      const dot = document.createElement("i");
      const size = Math.min(42, 10 * Math.sqrt(print.value / 100000));
      Object.assign(dot.style, { left: x + "px", top: y + "px", width: size + "px", height: size + "px",
        borderColor: print.color, background: print.color + "55" });
      layer.appendChild(dot);
    }
  }
  function visibleBar() {
    const range = chart.timeScale().getVisibleLogicalRange();
    return (range && bars[Math.min(bars.length - 1, Math.floor(range.to))]) || bars.at(-1);
  }
  chart.timeScale().subscribeVisibleLogicalRangeChange(() => {
    drawPrints();
    if (!hover) legend(visibleBar());
  });
  new ResizeObserver(drawPrints).observe(el("plot"));

  function markers() {
    const trades = replay && pressed("fills") ? fills(bars, positions) : [];
    const signals = [];
    if (replay && pressed("signals")) {
      const byClose = new Map(bars.map(bar => [bar.closeTime, timeOf(bar)]));
      for (const signal of snapshot.signals || []) {
        const time = byClose.get(signal.at);
        if (time == null) continue;
        const long = signal.signal === "LONG";
        signals.push({ time, position: long ? "belowBar" : "aboveBar", shape: "circle",
          color: long ? "#57bbfa" : "#ef90c1", size: 0.5 });
      }
    }
    price.setMarkers(trades.concat(liqs, signals).sort((a, b) => a.time - b.time));
  }
  function latest() {
    if (bars.length) chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, bars.length - (root.clientWidth < 600 ? 45 : 105)), to: bars.length + 5 });
  }
  function show(rows, reset = true) {
    if (!rows.length) throw new Error("No candles");
    bars = rows.map(bar => ({ ...bar }));
    let cumulative = 0;
    for (const bar of bars) {
      Object.assign(bar, flow(bar, cumulative));
      cumulative = bar.cvd ?? 0;
    }
    lookup = new Map(bars.map(bar => [timeOf(bar), bar]));
    digits = Math.min(10, Math.max(2, 5 - Math.floor(Math.log10(bars.at(-1).close))));
    price.applyOptions({ priceFormat: { type: "price", precision: digits, minMove: 10 ** -digits } });
    price.setData(bars.map(({ openTime, open, high, low, close }) => ({ time: openTime / 1000, open, high, low, close })));
    for (const [series, field] of [[total, "quoteVolume"], [buys, "buy"], [cvd, "cvd"]]) {
      series.setData(bars.map(bar => bar.buy == null ? { time: timeOf(bar) } : { time: timeOf(bar), value: bar[field] }));
    }
    markers();
    if (reset) latest();
    legend(lookup.get(hover) || visibleBar());
    el("message").textContent = "";
    drawPrints();
  }

  function begin(run) {
    if (entryLine) price.removePriceLine(entryLine);
    entryLine = null;
    session?.abort();
    session = new AbortController();
    clearTimeout(poll);
    clearTimeout(retry);
    socket?.close();
    replay = Boolean(run);
    bars = []; lookup.clear(); positions = []; prints = []; liqs = []; hover = null;
    price.setMarkers([]);
    for (const series of [price, total, buys, cvd]) series.setData([]);
    for (const id of ["price", "change", "ohlc", "cvd", "volume", "note", "status"]) el(id).textContent = "";
    el("bubbles").replaceChildren();
    press("live", !replay);
    press("run", replay);
    press("liq", false);
    el("liq").textContent = "● Liquidations";
    el("detail").textContent = "";
    el("signals").disabled = !run?.signals?.length;
    press("signals", false);
    el("run").disabled = !snapshot;
    el("jump").hidden = true;
    el("fills").disabled = !replay;
    el("prints").disabled = replay;
    el("liq").disabled = true;
    el("message").textContent = "Loading candles…";
    marketSymbol = symbol.value;
    chart.timeScale().applyOptions({ timeVisible: !/[DWM]$/.test(interval.value) });
    el("title").textContent = marketSymbol + " · " + interval.value + " · Binance Spot";
    return session.signal;
  }

  function live() {
    symbol.value = symbol.value.trim().toUpperCase();
    const signal = begin(null);
    el("note").textContent = "UTC · Volume and CVD in quote currency · Large trades accumulate while streaming. Liquidations show the largest closed bars from aggr.";
    el("prints").disabled = true;
    if (!/^[A-Z0-9]{3,30}$/.test(symbol.value)) {
      el("message").textContent = "Enter a Binance spot pair such as BTCUSDT.";
      return;
    }
    const selected = interval.value;
    const pair = symbol.value.toLowerCase(), tf = window.MarketTimeframes.binance(selected);
    const grouped = ["2m", "10m", "3M"].includes(selected);
    let source = [];
    const url = "https://data-api.binance.vision/api/v3/klines?symbol=" + symbol.value + "&interval=" + tf + "&limit=" + (grouped ? 1000 : 500);
    if (selected === "3M") el("note").textContent = "Calendar quarters · Limited exchange history may be too short for strategy warmup.";
    let lastTick = 0;
    function connect() {
      if (signal.aborted) return;
      const stream = new WebSocket("wss://data-stream.binance.vision/stream?streams=" + pair + "@kline_" + tf + "/" + pair + "@aggTrade");
      socket = stream;
      stream.onclose = () => {
        if (signal.aborted) return;
        lastTick = 0;
        el("prints").disabled = true;
        status("Polling · 15s");
        retry = setTimeout(connect, 15000);
      };
      stream.onmessage = event => {
        if (signal.aborted || !bars.length) return;
        const { data } = JSON.parse(event.data);
        const last = grouped ? source.at(-1) : bars.at(-1);
        if (data.e === "aggTrade") {
          const value = data.p * data.q;
          if (value >= 100000 && data.T >= last.openTime && data.T <= last.closeTime) {
            prints.push({ time: timeOf(bars.at(-1)), price: +data.p, value, color: data.m ? red : green });
            if (prints.length > 150) prints.shift();
            drawPrints();
          }
          return;
        }
        const k = data.k;
        if (!k || k.t < last.openTime || k.t > last.closeTime + 1) return;
        lastTick = Date.now();
        el("prints").disabled = false;
        status("● Streaming", true);
        const bar = candle([k.t, k.o, k.h, k.l, k.c, k.v, k.T, k.q, null, null, k.Q]);
        if (grouped) {
          if (k.t === last.openTime) source[source.length - 1] = bar;
          else {
            source.push(bar);
            if (source.length > 1000) source.shift();
          }
          show(window.MarketTimeframes.aggregate(source, selected), false);
          return;
        }
        if (k.t !== last.openTime) {
          show(bars.slice(-499).concat(bar), false);
          return;
        }
        Object.assign(bar, flow(bar, bars.at(-2)?.cvd ?? 0));
        bars[bars.length - 1] = bar;
        const time = timeOf(bar);
        lookup.set(time, bar);
        price.update({ time, open: bar.open, high: bar.high, low: bar.low, close: bar.close });
        total.update({ time, value: bar.quoteVolume });
        buys.update({ time, value: bar.buy });
        cvd.update({ time, value: bar.cvd });
        legend(lookup.get(hover) || visibleBar());
        drawPrints();
      };
    }

    async function refresh() {
      if (signal.aborted) return;
      if (Date.now() - lastTick > 12000) {
        try {
          const response = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]), credentials: "omit" });
          if (!response.ok) throw new Error("Market unavailable");
          const rows = await response.json();
          if (signal.aborted) return;
          if (Date.now() - lastTick > 12000) {
            const first = !bars.length;
            source = rows.map(candle);
            show(window.MarketTimeframes.aggregate(source, selected), first);
            if (selected === "3M" && bars.length < 62) {
              el("note").textContent = marketSymbol + " has " + bars.length + " calendar quarters. Backtests need at least 62 candles. Choose a shorter timeframe to run a strategy.";
            }
            status("Polling · 15s");
            el("liq").disabled = ["1W", "3D", "1M", "3M"].includes(selected);
            if (first) connect();
          }
        } catch {
          if (signal.aborted) return;
          status("Feed offline");
          if (!bars.length) el("message").textContent = "No spot data. Check the symbol or connection. Select Live to retry.";
          else status("Stale · retrying");
        }
      }
      poll = setTimeout(refresh, 15000);
    }
    refresh();
  }

  function showRun(run) {
    if (!run.chartBars?.length) return;
    // Keep a completed snapshot available without replacing a newer market selection.
    if (run.symbol !== symbol.value.trim().toUpperCase() || run.interval !== interval.value) {
      snapshot = run;
      el("run").disabled = false;
      el("note").textContent = "Select Backtest to review " + run.symbol + " " + run.interval + ".";
      return;
    }
    snapshot = run;
    symbol.value = run.symbol;
    interval.value = run.interval;
    begin(run);
    positions = [...(run.trades || []), ...(run.openAtEnd || [])]
      .sort((a, b) => Date.parse(a.openedAt) - Date.parse(b.openedAt));
    press("fills", true);
    press("signals", !positions.length && Boolean(run.signals?.length));
    el("fills").disabled = !positions.length;
    el("liq").disabled = ["1W", "3D", "1M", "3M"].includes(run.interval);
    el("jump").replaceChildren(new Option("Find trade (" + positions.length + ")", ""));
    positions.forEach((trade, index) => {
      const result = trade.rMultiple == null ? "Open" : trade.rMultiple + "R";
      el("jump").add(new Option("#" + (index + 1) + " " + trade.direction + " · " + trade.openedAt.slice(0, 16).replace("T", " ") + " · " + result, index));
    });
    el("jump").hidden = !positions.length;
    show(run.chartBars);
    // Start near the latest entry, with room for its exit and the preceding setup.
    if (positions.length) {
      const last = positions.at(-1);
      const i = bars.findIndex(bar => bar.closeTime === Date.parse(last.openedAt));
      const count = root.clientWidth < 600 ? 45 : 115;
      if (i >= 0 && i < bars.length - count + 10) {
        const to = Math.min(bars.length + 5, i + Math.floor(count * 0.55));
        chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, to - count), to });
      }
    }
    status("Snapshot · " + run.chartBars.length + " bars");
    el("note").textContent = (run.strategyName || run.strategy) + " · " + (run.warmupBars || 0) +
      " warmup bars · " + (positions.length ? "L / S entry · gold square for exits, including partial fills" : "No fills") +
      " · " + (run.signals || []).length + " raw signals (blue long, pink short) · UTC · CVD starts at the first loaded candle.";
  }

  el("jump").onchange = () => {
    if (entryLine) price.removePriceLine(entryLine);
    entryLine = null;
    const trade = positions[el("jump").value];
    if (!trade) return showRun(snapshot);
    const start = bars.findIndex(bar => bar.closeTime === Date.parse(trade.openedAt));
    if (start < 0) return;
    const end = trade.closedAt ? bars.findIndex(bar => bar.closeTime === Date.parse(trade.closedAt)) : bars.length - 1;
    press("fills", true);
    markers();
    entryLine = price.createPriceLine({
      price: trade.entryPrice, color: trade.direction === "LONG" ? green : red, title: "Entry",
      lineWidth: 1, lineStyle: L.LineStyle.Dashed, axisLabelVisible: true,
    });
    chart.timeScale().setVisibleLogicalRange({ from: start - 12, to: Math.max(end + 10, start + 30) });
    el("note").textContent = trade.direction + " · Entry " + fmt(trade.entryPrice) + " · " +
      (trade.exits || []).map(exit => exit.reason + " " + fmt(exit.price)).join(" · ") +
      (trade.closedAt ? "" : " · Open at end") + " · UTC";
  };

  let liqRequest;
  el("liq").onclick = async () => {
    liqRequest?.abort();
    const button = el("liq");
    press("liq", !pressed("liq"));
    liqs = [];
    markers();
    button.textContent = "● Liquidations";
    if (!pressed("liq")) return;
    const request = new AbortController();
    liqRequest = request;
    const signal = AbortSignal.any([session.signal, request.signal]);
    const market = "BINANCE_FUTURES:" + marketSymbol.toLowerCase();
    const step = bars[0].closeTime + 1 - bars[0].openTime;
    const closed = bars.filter(bar => bar.closeTime < Date.now());
    button.textContent = "Loading aggr…";
    try {
      const url = "https://api.aggr.trade/historical/" +
        [closed[0].openTime, closed.at(-1).closeTime + 1, step, encodeURIComponent(market)].join("/");
      const response = await fetch(url, { credentials: "omit", referrerPolicy: "no-referrer",
        signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]) });
      if (!response.ok) throw new Error("Unavailable");
      const data = await response.json();
      if (signal.aborted) return;
      liqs = liquidations(data, market, closed)
        .sort((a, b) => b.value - a.value).slice(0, 10);
      button.textContent = liqs.length ? "● Perp liquidations · Top " + liqs.length : "No aggr events";
      markers();
    } catch {
      if (signal.aborted) return;
      button.textContent = "aggr unavailable · retry";
      press("liq", false);
    }
  };
  el("prints").onclick = () => { press("prints", !pressed("prints")); drawPrints(); };
  el("signals").onclick = () => { press("signals", !pressed("signals")); markers(); };
  el("fills").onclick = () => {
    press("fills", !pressed("fills"));
    entryLine?.applyOptions({ lineVisible: pressed("fills"), axisLabelVisible: pressed("fills") });
    markers();
  };
  el("fit").onclick = () => chart.timeScale().fitContent();
  el("reset").onclick = latest;
  el("expand").hidden = !document.fullscreenEnabled;
  el("expand").onclick = () => document.fullscreenElement ? document.exitFullscreen() : root.requestFullscreen();
  el("live").onclick = live;
  el("run").onclick = () => {
    symbol.value = snapshot.symbol;
    interval.value = snapshot.interval;
    showRun(snapshot);
  };
  symbol.addEventListener("change", live);
  interval.addEventListener("change", live);
  window.LabChart = {
    showRun,
    clearRun() {
      snapshot = null;
      el("run").disabled = true;
      if (replay) live();
    },
  };
  window.addEventListener("pagehide", () => {
    session?.abort();
    clearTimeout(poll);
    clearTimeout(retry);
    socket?.close();
  });
  window.addEventListener("pageshow", event => { if (event.persisted && !replay) live(); });
  live();
})();
