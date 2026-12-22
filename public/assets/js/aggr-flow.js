// Read-only Trading Lab overlay using the aggr-server historical point format.
(function () {
  "use strict";

  const day = 86400000;
  const { bounds } = typeof module !== "undefined" ? require("./market-timeframes") : window.MarketTimeframes;
  function query(run, now = Date.now()) {
    if (!/^[A-Z0-9]{3,30}$/.test(run.symbol || "") || !run.bars) return null;
    // Group daily aggr points across actual calendar boundaries for long bars.
    const entries = (run.trades || []).map(trade => {
      const close = Date.parse(trade.openedAt);
      const [start, end] = bounds(close, run.interval || "");
      return { trade, start, end, close };
    }).filter(e => e.end === e.close + 1 && e.end > 0 && e.end <= now);
    if (!entries.length) return null;
    const market = "BINANCE:" + run.symbol.toLowerCase();
    const step = Math.min(entries[0].end - entries[0].start, day);
    const from = Math.min(...entries.map(e => e.start));
    const to = Math.max(...entries.map(e => e.end));
    const url = "https://api.aggr.trade/historical/" + [from, to, step, encodeURIComponent(market)].join("/");
    return { entries, market, step, url };
  }

  function match(request, payload) {
    if (payload.format !== "point" || !Array.isArray(payload.results) || !payload.columns) {
      throw new Error("Unexpected aggr response");
    }
    const points = new Map();
    const col = payload.columns;
    for (const row of payload.results) {
      if (!Array.isArray(row) || row[col.market] !== request.market) continue;
      const start = row[col.time] * 1000;
      const buy = row[col.vbuy], sell = row[col.vsell];
      if (![buy, sell].every(n => Number.isFinite(n) && n >= 0) || points.has(start)) {
        points.set(start, null);
      } else {
        points.set(start, { buy, sell });
      }
    }
    return request.entries.map(({ trade, start, end }) => {
      let buy = 0, sell = 0;
      for (let t = start; t < end; t += request.step) {
        const point = points.get(t);
        if (!point) return { trade, end };
        buy += point.buy;
        sell += point.sell;
      }
      return { trade, end, buy, sell, delta: buy - sell };
    });
  }

  function render(output, rows) {
    const covered = rows.filter(row => row.delta != null).length;
    output.textContent = covered + " of " + rows.length + " closed trades matched. " +
      (covered ? "Volumes in quote currency. Delta = buys − sells." : "No matching aggr history for these entries.");
    if (!covered) return;
    const wrap = document.createElement("div");
    wrap.className = "de-table-wrap tl-aggr-table";
    wrap.innerHTML = '<table class="de-table"><thead><tr><th>Entry (UTC)</th><th>Side</th>' +
      '<th>Buys</th><th>Sells</th><th>Delta</th><th>Buy share</th><th>Result</th></tr></thead><tbody></tbody></table>';
    const body = wrap.querySelector("tbody");
    const volume = new Intl.NumberFormat("en-US", { maximumSignificantDigits: 6 });
    for (const { trade, end, buy, sell, delta } of rows) {
      const row = body.insertRow();
      row.insertCell().textContent = new Date(end - 1).toISOString().slice(0, 19).replace("T", " ");
      row.insertCell().textContent = trade.direction;
      for (const n of [buy, sell, delta]) {
        row.insertCell().textContent = n == null ? "—" : volume.format(n);
      }
      row.cells[4].className = delta > 0 ? "tl-up" : delta < 0 ? "tl-down" : "";
      row.insertCell().textContent = buy + sell > 0 ? (100 * buy / (buy + sell)).toFixed(1) + "%" : "—";
      row.insertCell().textContent = trade.rMultiple == null ? "—" : trade.rMultiple + "R";
    }
    output.appendChild(wrap);
  }

  function mount(root, run) {
    const request = query(run);
    if (!root || !request) return;
    root.innerHTML = '<div class="de-toolbar"><button type="button" class="aia-run-btn">Load aggr order flow</button></div>' +
      '<div class="de-card-note"></div><div class="tl-bt-meta" role="status"></div>';
    root.querySelector(".de-card-note").textContent = "Binance spot · " + run.symbol + " " + run.interval +
      " · Sends the market, interval and date range to api.aggr.trade. Entry candle volume is for review only and does not affect fills or returns.";
    const button = root.querySelector("button");
    const output = root.querySelector('[role="status"]');
    button.addEventListener("click", async () => {
      button.disabled = true;
      output.textContent = "Loading historical order flow…";
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12000);
      try {
        const response = await fetch(request.url, {
          credentials: "omit", referrerPolicy: "no-referrer", signal: controller.signal,
        });
        if (!response.ok) throw new Error("aggr unavailable");
        render(output, match(request, await response.json()));
        button.textContent = "Refresh aggr order flow";
      } catch {
        output.textContent = "Could not load aggr history. Try again later. Backtest results are unchanged.";
      } finally {
        clearTimeout(timer);
        button.disabled = false;
      }
    });
  }

  if (typeof module !== "undefined") module.exports = { query, match };
  else window.AggrFlow = { mount };
})();
