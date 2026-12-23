// The account's performance over time: equity, cumulative P&L or drawdown, in
// dollars or percent. Built from the closed trades in the paper ledger.
(function () {
  "use strict";

  // One point per closing time, then where the account stands now. The opening
  // balance is worked back from today's, so a ledger longer than the history
  // we were sent still draws the balances the account really had.
  function points(detail, now = Date.now()) {
    const stats = detail.stats || {};
    const trades = (detail.history || [])
      .filter(trade => Number.isFinite(Date.parse(trade.closedAt)) && Number.isFinite(Number(trade.pnl)))
      .sort((a, b) => Date.parse(a.closedAt) - Date.parse(b.closedAt));
    if (!trades.length) return [];
    const sum = (list, field) => list.reduce((total, item) => total + (Number(item[field]) || 0), 0);
    let equity = Number(stats.balance) - sum(trades, "pnl") - sum(detail.openPositions || [], "realizedPnl");
    const start = Number(stats.startingBalance) || 0;
    const first = Math.min(...trades.map(trade => Date.parse(trade.openedAt) || Date.parse(trade.closedAt)));
    const byTime = new Map([[Math.floor(first / 1000) - 1, equity]]);
    for (const trade of trades) {
      equity += Number(trade.pnl);
      byTime.set(Math.floor(Date.parse(trade.closedAt) / 1000), equity);
    }
    const last = Math.max(...byTime.keys());
    byTime.set(Math.max(last + 1, Math.floor(now / 1000)), Number(stats.equity));
    let peak = -Infinity;
    return [...byTime].map(([time, value]) => {
      peak = Math.max(peak, value);
      return { time, equity: value, pnl: value - start, drawdown: value - peak, peak, start };
    });
  }

  // Equity in percent is the return on the starting balance, so its zero line
  // is break-even, as the starting balance is in dollars.
  function series(rows, view, unit) {
    return rows.map(row => {
      const percent = view === "drawdown"
        ? (row.peak > 0 ? row.drawdown / row.peak * 100 : 0)
        : (row.start ? row.pnl / row.start * 100 : 0);
      return { time: row.time, value: unit === "percent" ? percent : row[view] };
    });
  }

  if (typeof module !== "undefined") {
    module.exports = { points, series };
    return;
  }

  const root = document.getElementById("lab-equity");
  if (!root) return;
  const views = [["equity", "Equity"], ["pnl", "Cumulative PnL"], ["drawdown", "Drawdown"]];
  const group = (name, items) => `<div class="le-group" role="group" aria-label="${name}">` +
    items.map(([id, label, title]) => `<button type="button" data-${name}="${id}" aria-label="${title || label}">${label}</button>`).join("") + "</div>";
  root.innerHTML = `
  <div class="le-tools">
    ${group("view", views)}
    <span class="le-range" id="le-range"></span>
    ${group("unit", [["dollar", "$", "Show dollars"], ["percent", "%", "Show percent"]])}
    <button type="button" class="le-expand" id="le-expand" aria-label="Toggle fullscreen" title="Fullscreen"><svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M1 6V1h5m4 0h5v5m0 4v5h-5m-4 0H1v-5"/></svg></button>
  </div>
  <div class="le-stage">
    <div id="le-plot"></div>
    <div class="le-legend"><i></i><span id="le-label"></span> <strong id="le-value"></strong> <small id="le-when"></small></div>
    <div class="le-message" id="le-message" role="status">Loading account performance…</div>
  </div>`;

  const el = id => document.getElementById("le-" + id);
  const L = window.LightweightCharts;
  if (!L) {
    el("message").textContent = "Chart unavailable. The trades below still work.";
    window.LabEquity = { set() {} };
    return;
  }
  let rows = [], data = [], view = "equity", unit = "dollar", accountId;
  const money = value => value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const format = value => unit === "percent" ? value.toFixed(2) + "%" : money(value);
  const chart = L.createChart(el("plot"), {
    autoSize: true,
    layout: { background: { color: "#07090f" }, textColor: "#b6c0cf", fontSize: 11, attributionLogo: false },
    grid: { vertLines: { visible: false }, horzLines: { color: "#1c222d", style: L.LineStyle.Dotted } },
    rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.16, bottom: 0.06 } },
    timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false, minBarSpacing: 0.05 },
    crosshair: { mode: L.CrosshairMode.Magnet },
    localization: { priceFormatter: format },
  });
  const line = chart.addBaselineSeries({
    topLineColor: "#1fa88c", topFillColor1: "rgba(31,168,140,.38)", topFillColor2: "rgba(31,168,140,.08)",
    bottomLineColor: "#f23645", bottomFillColor1: "rgba(242,54,69,.08)", bottomFillColor2: "rgba(242,54,69,.38)",
    lineWidth: 2, lineType: L.LineType.WithSteps, priceLineVisible: false,
  });
  let baseline;

  function legend(point) {
    const shown = point || data.at(-1);
    if (!shown) return;
    const base = view === "equity" && unit === "dollar" ? rows[0].start : 0;
    el("label").textContent = views.find(([id]) => id === view)[1];
    el("value").textContent = format(shown.value);
    root.querySelector(".le-legend").dataset.tone = shown.value < base ? "down" : "up";
    el("when").textContent = point ? new Date(point.time * 1000).toISOString().slice(0, 16).replace("T", " ") + " UTC" : "";
  }
  chart.subscribeCrosshairMove(event => {
    const value = event.seriesData.get(line)?.value;
    legend(value == null ? null : { time: event.time, value });
  });

  function draw(fit) {
    for (const [name, value] of [["view", view], ["unit", unit]]) {
      root.querySelectorAll(`[data-${name}]`).forEach(button =>
        button.setAttribute("aria-pressed", String(button.dataset[name] === value)));
    }
    root.querySelector(".le-legend").hidden = !rows.length;
    data = series(rows, view, unit);
    if (baseline) line.removePriceLine(baseline);
    baseline = null;
    line.setData(data);
    if (!rows.length) return;
    const base = view === "equity" && unit === "dollar" ? rows[0].start : 0;
    line.applyOptions({ baseValue: { type: "price", price: base } });
    baseline = line.createPriceLine({ price: base, color: "#8d96a5", lineWidth: 1, lineStyle: L.LineStyle.Solid, axisLabelVisible: true });
    if (fit) chart.timeScale().fitContent();
    legend();
  }

  root.addEventListener("click", event => {
    const button = event.target.closest("[data-view], [data-unit]");
    if (!button) return;
    view = button.dataset.view || view;
    unit = button.dataset.unit || unit;
    draw(false);
  });
  el("expand").hidden = !document.fullscreenEnabled;
  el("expand").onclick = () => document.fullscreenElement ? document.exitFullscreen() : root.requestFullscreen();

  window.LabEquity = {
    set(detail) {
      const changed = accountId !== detail.id;
      accountId = detail.id;
      rows = points(detail);
      const day = time => new Date(time * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
      const count = (detail.history || []).length, all = detail.totalTrades || count;
      el("range").textContent = rows.length
        ? day(rows[0].time) + " – " + day(rows.at(-1).time) + (all > count ? " · last " + count.toLocaleString() + " of " + all.toLocaleString() + " trades" : "")
        : "";
      el("message").textContent = rows.length ? "" : "No closed trades yet. " + (detail.name || "This account") + "'s curve starts with its first one.";
      draw(changed);
    },
  };
  draw(false);
})();
