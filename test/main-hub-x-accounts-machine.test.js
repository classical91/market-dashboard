"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const http = require("node:http");
const { createSiteAuth } = require("../src/middleware/site-auth");
const KEY = "main-hub-x-accounts-test-key";

async function start(t, adminKey = KEY) {
  const app = express();
  const auth = createSiteAuth({ sitePassword: "owner-test-password", adminKey });
  app.use(auth.requireAccess);
  // A 200 proves site auth let the request through to the route.
  app.use((req, res) => res.json({ reached: req.method + " " + req.path }));
  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => { server.closeAllConnections(); return new Promise(resolve => server.close(resolve)); });
  return `http://127.0.0.1:${server.address().port}`;
}

const allowed = [
  ["GET", "/api/x/templates"],
  ["GET", "/api/x/accounts/config"],
  ["POST", "/api/x/accounts/config"],
  ["POST", "/api/x/templates"],
  ["POST", "/api/x/templates/ai/accounts"],
  ["DELETE", "/api/x/templates/ai/accounts/OpenAI"],
  ["DELETE", "/api/x/templates/ai-labs/accounts/@AnthropicAI"],
];

test("Main Hub's server key reaches exactly the X account calls its Settings page makes", async t => {
  const base = await start(t);
  for (const [method, path] of allowed) {
    const response = await fetch(base + path, { method, headers: { "x-admin-key": KEY } });
    assert.equal(response.status, 200, method + " " + path);
  }
});

test("without the right header those calls stay behind the owner session", async t => {
  const base = await start(t);
  for (const [method, path] of allowed) {
    for (const headers of [{}, { "x-admin-key": "wrong" }, { Authorization: `Bearer ${KEY}` }]) {
      assert.equal((await fetch(base + path, { method, headers })).status, 401, method + " " + path);
    }
    assert.equal((await fetch(base + path + "?key=" + KEY, { method })).status, 401);
  }
});

test("the key opens nothing that untracks accounts or edits templates wholesale", async t => {
  const base = await start(t);
  const headers = { "x-admin-key": KEY };
  for (const [method, path] of [
    ["DELETE", "/api/x/accounts/config/OpenAI"],
    ["PUT", "/api/x/templates/ai"],
    ["DELETE", "/api/x/templates/ai"],
    ["PUT", "/api/x/templates/order"],
    ["POST", "/api/x/templates/ai/duplicate"],
    ["PUT", "/api/x/templates/ai/accounts"],
    ["GET", "/api/x/templates/ai/accounts"],
    ["DELETE", "/api/x/templates/ai/accounts/not a handle"],
    ["DELETE", "/api/x/templates/ai/accounts/OpenAI/extra"],
    ["POST", "/api/x/templates/AI_Bad/accounts"],
    ["GET", "/api/x/diagnostics"],
    ["GET", "/api/x/following"],
    ["POST", "/api/x/broadcast"],
  ]) {
    assert.equal((await fetch(base + path, { method, headers })).status, 401, method + " " + path);
  }
});

test("the exemption fails closed when the dashboard has no admin key", async t => {
  const base = await start(t, "");
  for (const [method, path] of allowed) {
    assert.equal((await fetch(base + path, { method, headers: { "x-admin-key": KEY } })).status, 401, method + " " + path);
  }
});
