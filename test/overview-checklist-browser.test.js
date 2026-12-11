"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const express = require("express");
const { chromium } = require("playwright");

const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || chromium.executablePath();
const publicDir = path.join(__dirname, "..", "public");

test("Overview checklist links, saves progress, and resets on local calendar days", {
  skip: !fs.existsSync(executablePath) && "Install Chromium or set PLAYWRIGHT_CHROMIUM_EXECUTABLE",
}, async () => {
  const app = express();
  app.get("/overview-v2", (_req, res) => {
    const html = fs.readFileSync(path.join(publicDir, "overview-v2.html"), "utf8");
    res.type("html").send(html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, (tag) =>
      tag.includes('src="/assets/js/overview-v2-checklist.js"') ? tag : ""));
  });
  app.use(express.static(publicDir));
  const server = app.listen(0, "127.0.0.1");
  let browser;
  try {
    await new Promise((resolve) => server.once("listening", resolve));
    browser = await chromium.launch({ executablePath, args: ["--no-sandbox"] });
    const page = await browser.newPage({ timezoneId: "America/Los_Angeles", viewport: { width: 390, height: 700 } });
    const base = `http://127.0.0.1:${server.address().port}`;
    await page.route("**/*", (route) =>
      route.request().url().startsWith(base + "/") ? route.continue() : route.abort());
    await page.clock.install({ time: new Date("2026-03-08T07:58:00Z") });
    await page.clock.pauseAt(new Date("2026-03-08T07:59:00Z"));
    await page.goto(base + "/overview-v2");
    const widget = page.getByRole("region", { name: "Market checklist" });
    const market = widget.getByRole("checkbox", { name: "Mark Market matrix reviewed" });
    const cadence = widget.getByLabel("Reset", { exact: true });
    const bounds = await widget.boundingBox();
    assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= 390 && bounds.y < 350);
    assert.equal(await cadence.inputValue(), "1");
    await market.check();
    assert.equal(await widget.getByRole("status").textContent(), "1 of 6 reviewed");

    await widget.getByRole("link", { name: "Macro indicators" }).click();
    await page.waitForURL(base + "/market-intel.html#macro-indicators");
    await page.goBack();
    assert.equal(await market.isChecked(), true);
    await page.clock.fastForward(120000);
    assert.equal(await market.isChecked(), false);

    await market.check();
    await cadence.selectOption("2");
    await page.reload();
    assert.equal(await cadence.inputValue(), "2");
    assert.equal(await market.isChecked(), true);
    const hour = 3600000;
    await page.clock.fastForward(46 * hour);
    assert.equal(await market.isChecked(), true);
    await page.clock.fastForward(hour);
    assert.equal(await market.isChecked(), false, "March 10 starts 47 hours after March 8 started");

    await cadence.selectOption("7");
    await market.check();
    await page.clock.fastForward(6 * 24 * hour);
    assert.equal(await market.isChecked(), true);
    await page.clock.fastForward(24 * hour);
    assert.equal(await market.isChecked(), false);
    await widget.getByRole("link", { name: "Market matrix" }).click();
    await page.waitForURL(base + "/overview-v2#market-matrix");
  } finally {
    await browser?.close();
    await new Promise((resolve) => server.close(resolve));
  }
});
