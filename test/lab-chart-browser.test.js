"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const executablePath = [chromium.executablePath(), "/usr/bin/chromium"].find(p => fs.existsSync(p));

test("Trades loads older fills and resets a manually scaled axis across symbols", {
  skip: !executablePath && "Chromium unavailable",
}, async t => {
  const browser = await chromium.launch({ executablePath });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  const account = { name: "Paper", id: "mindset_v1", openPositions: [] };
  const history = Array.from({ length: 51 }, (_, i) => {
    const time = Date.UTC(2025, 0, 1 + i);
    const price = i ? 0.76 : 59.71;
    return { id: String(i), symbol: i ? "XRPUSDT" : "SOLUSDT", direction: "SHORT",
      entryPrice: price, exitPrice: price, timeframe: "1m", openedAt: new Date(time).toISOString(),
      closedAt: new Date(time + 600000).toISOString(), pnl: 0, rMultiple: 0 };
  });
  const errors = [];
  page.on("pageerror", err => errors.push(err.message));
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    const p = url.pathname;
    if (p === "/api/trading-lab") return route.fulfill({ json: { accounts: [account] } });
    if (p.endsWith("/strategy-accounts/mindset_v1")) return route.fulfill({
      json: { ...account, totalTrades: 51, history: history.slice(1).reverse() },
    });
    if (p.endsWith("/history") && url.searchParams.get("before") === "1") {
      return route.fulfill({ json: { items: [history[0]], total: 51 } });
    }
    if (p.endsWith("/klines")) {
      const start = Number(url.searchParams.get("startTime"));
      const v = url.searchParams.get("symbol") === "SOLUSDT" ? 59.71 : 0.76;
      return route.fulfill({ json: Array.from({ length: 91 }, (_, i) => {
        const time = start + i * 60000;
        return [time, v, v * 1.01, v * 0.99, v, 10, time + 59999, 100, 5, 4, 40];
      }) });
    }
    if (p === "/assets/js/lab-chart.js") {
      // Observe the real candlestick series through the library's public API.
      const body = fs.readFileSync(path.join(__dirname, "../public", p), "utf8")
        .replace("const price = chart.addCandlestickSeries", "const price = window.series = chart.addCandlestickSeries");
      return route.fulfill({ body, contentType: "application/javascript" });
    }
    if (p === "/trading-lab-trades.html" || /^\/assets\/(styles|vendor)\//.test(p) ||
        /\/(market-timeframes|trade-review|trading-lab)\.js$/.test(p)) {
      return route.fulfill({ path: path.join(__dirname, "../public", p) });
    }
    return route.fulfill({ json: {} });
  });
  await page.goto("http://localhost/trading-lab-trades.html");
  await page.waitForFunction(() => document.querySelector("#lc-price").textContent.startsWith("0.76"));
  await page.evaluate(() => window.series.priceScale().applyOptions({ autoScale: false }));
  await page.click("#tl-older");
  await page.waitForFunction(() => document.querySelector("#lc-jump").length === 51);
  assert.equal(await page.inputValue("#lc-jump"), "50");
  await page.selectOption("#lc-jump", "0");
  await page.waitForFunction(() => document.querySelector("#lc-price").textContent.startsWith("59.71"));
  await page.waitForFunction(() => {
    const y = window.series.priceToCoordinate(59.71);
    return y > 0 && y < document.querySelector("#lc-plot").clientHeight;
  });
  assert.equal(await page.isVisible("#tl-older"), false);
  assert.deepEqual(errors, []);
});
