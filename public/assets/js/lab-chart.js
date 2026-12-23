(function () {
  "use strict";

  const review = typeof module !== "undefined" ? require("./trade-review") : window.TradeReview;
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

  function fills(bars, positions, focus = null) {
    const at = timestamp => {
      const i = review.barIndex(bars, timestamp);
      return i < 0 ? null : timeOf(bars[i]);
    };
    const markers = [];
    const exitBars = new Set();
    for (const position of positions) {
      const long = position.direction === "LONG";
      const entry = at(position.openedAt);
      if (entry != null) markers.push({
        time: entry, position: long ? "belowBar" : "aboveBar", color: long ? green : red,
        shape: long ? "arrowUp" : "arrowDown", text: position === focus ? (long ? "Long entry" : "Short entry") : (long ? "L" : "S"),
      });
      for (const exit of review.executions(position).slice(1)) {
        const time = at(exit.at);
        // Stack overlapping exits only in the hover detail, where each fill has a price.
        const key = position === focus ? exit.label + time : position.direction + time;
        if (time == null || exitBars.has(key)) continue;
        exitBars.add(key);
        markers.push({ time, position: long ? "aboveBar" : "belowBar",
          shape: "square", color: "#ffc16b", text: position === focus ? exit.label : "", size: 0.55 });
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

  // Backtest and Trades share this chart. The page says which one it is with
  // data-mode, and only the controls that belong to that page are shown.
  const root = document.getElementById("lab-chart");
  const paperPage = root.dataset.mode === "paper";
  root.innerHTML = `
  <div class="lc-tools">
    <input class="aia-select tl-input" id="tl-bt-symbol" type="text" value="BTCUSDT" aria-label="Binance spot symbol" list="lc-symbols" maxlength="30" />
    <select class="aia-select" id="tl-bt-interval" aria-label="Chart and backtest timeframe" title="m = minutes, M = calendar months">
      <option value="1m">1m</option>
      <option value="2m">2m</option>
      <option value="3m">3m</option>
      <option value="5m">5m</option>
      <option value="10m">10m</option>
      <option value="15m">15m</option>
      <option value="30m">30m</option>
      <option value="1h">1h</option>
      <option value="2h">2h</option>
      <option value="4h" selected>4h</option>
      <option value="6h">6h</option>
      <option value="8h">8h</option>
      <option value="12h">12h</option>
      <option value="1D">1D</option>
      <option value="3D">3D</option>
      <option value="1W">1W</option>
      <option value="1M">1M</option>
      <option value="3M">3M</option>
    </select>
    <datalist id="lc-symbols"><option>BTCUSDT</option><option>ETHUSDT</option><option>SOLUSDT</option><option>XRPUSDT</option><option>BNBUSDT</option></datalist>
    <div class="lc-group">
      <button id="lc-live" aria-pressed="true">Live</button>
      <button id="lc-paper" aria-pressed="false" disabled>Paper</button>
      <button id="lc-run" aria-pressed="false" disabled>Backtest</button>
    </div>
    <span id="lc-status" role="status"></span>
    <div class="lc-actions">
      <button id="lc-fit" title="Fit all candles">Fit</button>
      <button id="lc-reset" title="Show latest candles">Latest</button>
      <button id="lc-expand" aria-label="Toggle fullscreen" title="Fullscreen"><svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M1 6V1h5m4 0h5v5m0 4v5h-5m-4 0H1v-5"/></svg></button>
    </div>
  </div>
  <div class="lc-heading">
    <strong id="lc-title"></strong>
    <span id="lc-price"></span><span id="lc-change"></span>
    <span id="lc-ohlc"></span>
  </div>
  <div class="lc-stage">
    <div id="lc-plot"></div>
    <div id="lc-bubbles"></div>
    <div id="lc-volume"></div>
    <div id="lc-cvd"></div>
    <div id="lc-detail"></div>
    <div id="lc-message" role="status"></div>
  </div>
  <div class="lc-tools lc-bottom">
    <button id="lc-prints" aria-pressed="true" title="Live Binance aggregate trades of at least 100,000 in quote currency">● Prints ≥100k</button>
    <button id="lc-liq" aria-pressed="false" title="Largest completed-bar Binance perpetual liquidation totals from api.aggr.trade for this market and date range">● Liquidations</button>
    <button id="lc-signals" aria-pressed="false" disabled title="Strategy signals before risk and position checks">Signals</button>
    <button id="lc-fills" aria-pressed="true" disabled>Fills</button>
    <select id="lc-account" aria-label="Paper strategy account" hidden></select>
    <button type="button" id="lc-prev" aria-label="Previous trade" hidden>‹</button>
    <select id="lc-jump" aria-label="Find a trade" hidden></select>
    <button type="button" id="lc-next" aria-label="Next trade" hidden>›</button>
    <a href="https://www.tradingview.com/" target="_blank" rel="noopener noreferrer">Lightweight Charts™ by TradingView</a>
  </div>
  <div id="lc-review" aria-label="Trade fills" aria-live="polite" hidden></div>
  <div id="lc-note" role="status"></div>
  `;

  const el = id => document.getElementById("lc-" + id);
  el(paperPage ? "run" : "paper").hidden = true;
  if (paperPage) el("live").setAttribute("aria-pressed", "false");
  const symbol = document.getElementById("tl-bt-symbol");
  const interval = document.getElementById("tl-bt-interval");
  const L = window.LightweightCharts;
  if (!L) {
    el("message").textContent = "Chart unavailable. Everything else on this page still works.";
    return;
  }

  const chart = L.createChart(el("plot"), {
    autoSize: true,
    layout: { background: { color: "#0b111d" }, textColor: "#95a6bf", fontSize: 11 },
    grid: { vertLines: { color: "#151f30" }, horzLines: { color: "#192335" } },
    rightPriceScale: { borderColor: "#253145", scaleMargins: { top: 0.07, bottom: 0.42 } },
    timeScale: { lockVisibleTimeRangeOnResize: true, timeVisible: true, secondsVisible: false, borderColor: "#253145", rightOffset: 5 },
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
  let paperMode = paperPage, account, focus;
  const paths = [];
  function clearPath() {
    while (paths.length) chart.removeSeries(paths.pop());
    focus = null;
    review.render(el("review"), null);
  }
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
    if (replay && !paperMode && pressed("signals")) {
      const signal = snapshot.signals?.find(item => item.at === bar.closeTime);
      if (signal) lines.push(signal.signal + " signal");
    }
    if (replay && pressed("fills")) {
      for (const trade of positions) {
        for (const fill of review.executions(trade)) {
          const time = Date.parse(fill.at);
          if (time >= bar.openTime && time <= bar.closeTime) lines.push(fill.label + " " + fmt(fill.price));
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
    const trades = replay && pressed("fills") ? fills(bars, positions, focus) : [];
    const signals = [];
    if (replay && !paperMode && pressed("signals")) {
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
  // A manual axis drag disables autoscaling, even across symbol changes.
  function resetPriceScale() {
    price.priceScale().applyOptions({ autoScale: true });
  }
  function latest() {
    resetPriceScale();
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

  function begin(run, paper = false) {
    clearPath();
    paperMode = paper;
    press("paper", paper);
    el("account").hidden = !paper;
    el("prev").hidden = el("next").hidden = true;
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
    press("run", replay && !paper);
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
    show(run.chartBars);
    status("Backtest · " + run.chartBars.length + " bars");
    const count = (run.signals || []).length;
    el("note").textContent = (run.strategyName || run.strategy) + " · " + positions.length + " trades · " +
      count + " raw signals · " + (run.skipped || []).length + " skipped · " +
      (positions.length ? "Select a trade or click its candle to inspect the fills." :
        "No trades opened. Signal dots show potential setups only.");
    setPicker(positions, positions.length - 1);
    if (positions.length) selectTrade(positions.at(-1));
    if (root.getBoundingClientRect().top < 0) root.scrollIntoView({ block: "start" });
  }

  function setPicker(list, index) {
    const jump = el("jump");
    jump.replaceChildren();
    list.forEach((trade, i) => {
      const result = trade.closedAt ? (trade.rMultiple == null ? "Closed" : trade.rMultiple + "R") : "Open";
      jump.add(new Option("#" + (i + 1) + " " + trade.symbol + " " + trade.direction + " · " +
        review.stamp(trade.openedAt).slice(0, 16) + " · " + result, i));
    });
    jump.selectedIndex = index;
    jump.hidden = !list.length;
    el("prev").hidden = el("next").hidden = list.length < 2;
    el("prev").disabled = index <= 0;
    el("next").disabled = index >= list.length - 1;
  }

  function selectTrade(trade) {
    resetPriceScale();
    clearPath();
    focus = trade;
    review.render(el("review"), trade);
    press("fills", true);
    markers();
    const events = review.executions(trade);
    const start = review.barIndex(bars, trade.openedAt);
    if (start < 0) {
      el("note").textContent += " Entry candle unavailable.";
      return;
    }
    const entry = { time: timeOf(bars[start]), value: trade.entryPrice };
    let end = start;
    // Each partial exit gets its own segment. For same-bar fills a line
    // series cannot contain duplicate times, so use separate price dots.
    function path(points, color) {
      const series = chart.addLineSeries({
        priceScaleId: "right", color, lineStyle: L.LineStyle.Dashed, lineWidth: 2,
        pointMarkersVisible: true, pointMarkersRadius: 4, crosshairMarkerVisible: false,
        priceLineVisible: false, lastValueVisible: false,
      });
      series.setData(points);
      paths.push(series);
    }
    path([entry], trade.direction === "LONG" ? green : red);
    for (const exit of events.slice(1)) {
      const index = review.barIndex(bars, exit.at);
      if (index < start) {
        el("note").textContent += " Exit candle unavailable.";
        continue;
      }
      end = Math.max(end, index);
      const dot = { time: timeOf(bars[index]), value: exit.price };
      path(index === start ? [dot] : [entry, dot], "#ffc16b");
    }
    if (!trade.closedAt) end = bars.length - 1;
    const padding = Math.max(8, Math.ceil((end - start) * 0.1));
    chart.timeScale().setVisibleLogicalRange({
      from: start - padding, to: Math.max(end + padding, start + 20),
    });
  }

  function paperTrades() {
    return [...(account.openPositions || []), ...(account.history || [])]
      .sort((a, b) => Date.parse(a.openedAt) - Date.parse(b.openedAt));
  }

  async function showPaper(chosen) {
    if (!account) return;
    const list = paperTrades();
    const trade = chosen || review.defaultTrade(list);
    const windowInfo = trade && review.paperWindow(trade);
    if (trade && windowInfo) {
      symbol.value = trade.symbol;
      interval.value = windowInfo.tf;
    }
    const signal = begin({}, true);
    el("fills").disabled = true;
    const label = account.name;
    status("Paper · " + label);
    setPicker(list, list.indexOf(trade));
    if (!trade) {
      el("title").textContent = account.name;
      el("message").textContent = "No trades in this paper account yet. Choose another account above.";
      return;
    }
    positions = [trade];
    review.render(el("review"), trade);
    el("note").textContent = "Paper account · " + account.name + " · " +
      (account.openPositions || []).length + " open · " + (account.totalTrades ?? (account.history || []).length) +
      " closed trades · Prices and times from the paper ledger.";
    if (!windowInfo || !/^[A-Z0-9]{3,30}$/.test(trade.symbol)) {
      el("message").textContent = "Chart unavailable for this instrument or time range. Recorded fills are below.";
      return;
    }
    const query = {
      symbol: trade.symbol, interval: window.MarketTimeframes.binance(windowInfo.tf),
      startTime: windowInfo.start, limit: 1000,
    };
    if (trade.closedAt) query.endTime = windowInfo.end;
    const params = new URLSearchParams(query);
    async function load() {
      const response = await fetch("https://data-api.binance.vision/api/v3/klines?" + params, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]), credentials: "omit", referrerPolicy: "no-referrer",
      });
      if (!response.ok) throw new Error("Candles unavailable");
      const rows = await response.json();
      if (!rows.length) throw new Error("No candles");
      return rows.map(candle);
    }
    // An open trade keeps moving, so its candles follow the market. The zoom
    // stays where the reader left it.
    async function follow() {
      try {
        const rows = await load();
        if (signal.aborted) return;
        show(rows, false);
        status("● Open trade · " + label, true);
      } catch {
        if (signal.aborted) return;
        status("Stale · retrying");
      }
      poll = setTimeout(follow, 15000);
    }
    try {
      const rows = await load();
      if (signal.aborted) return;
      show(rows);
      el("fills").disabled = false;
      selectTrade(trade);
      if (!trade.closedAt) {
        status("● Open trade · " + label, true);
        el("note").textContent += " Candles update every 15s. Press Refresh to check for new fills.";
        poll = setTimeout(follow, 15000);
      }
    } catch {
      if (signal.aborted) return;
      el("message").textContent = "Binance candles unavailable. Recorded paper fills are below.";
    }
  }

  function navigate(index) {
    if (paperMode) return showPaper(paperTrades()[index]);
    setPicker(positions, index);
    selectTrade(positions[index]);
  }
  el("jump").onchange = () => navigate(el("jump").selectedIndex);
  el("prev").onclick = () => navigate(el("jump").selectedIndex - 1);
  el("next").onclick = () => navigate(el("jump").selectedIndex + 1);
  el("paper").onclick = () => showPaper();
  chart.subscribeClick(event => {
    if (!replay || paperMode || !pressed("fills")) return;
    const bar = lookup.get(event.time);
    if (!bar) return;
    const index = positions.findIndex(t => review.executions(t).some(fill => {
      const when = Date.parse(fill.at);
      return when >= bar.openTime && when <= bar.closeTime;
    }));
    if (index >= 0) navigate(index);
  });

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
    paths.forEach(path => path.applyOptions({ visible: pressed("fills") }));
    markers();
  };
  el("fit").onclick = () => {
    resetPriceScale();
    chart.timeScale().fitContent();
  };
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
    setPaper(detail, accounts) {
      const changed = account?.id !== detail.id;
      const previous = changed ? null : focus?.id;
      account = detail;
      el("account").replaceChildren(...accounts.map(a => new Option(a.name, a.id)));
      el("account").value = account.id;
      el("paper").disabled = false;
      // Picking another account always shows its trades, even from the live chart.
      if (paperMode || (paperPage && changed)) showPaper(paperTrades().find(t => previous && t.id === previous));
    },
    updatePaperHistory(detail) {
      if (!paperMode || account !== detail) return;
      const list = paperTrades();
      setPicker(list, list.indexOf(positions[0]));
    },
    get paperAccountId() { return account?.id; },
    reviewPaper(trade) {
      showPaper(trade);
      root.scrollIntoView({ block: "start" });
    },
    clearRun() {
      snapshot = null;
      el("run").disabled = true;
      if (replay && !paperMode) live();
    },
  };
  window.addEventListener("pagehide", () => {
    session?.abort();
    clearTimeout(poll);
    clearTimeout(retry);
    socket?.close();
  });
  window.addEventListener("pageshow", event => { if (event.persisted && pressed("live")) live(); });
  // The paper page waits for its account, then opens on its open trade or the latest one.
  if (paperPage) el("message").textContent = "Loading paper account…";
  else live();
})();
