"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const http = require("node:http");
const { createSiteAuth } = require("../src/middleware/site-auth");
const KEY = "main-hub-handles-test-key";

async function start(t, adminKey = KEY) {
  const app = express();
  const auth = createSiteAuth({ sitePassword: "owner-test-password", adminKey });
  app.use(auth.requireAccess);
  app.use((req, res) => res.json({ reached: req.method + " " + req.path }));
  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => { server.closeAllConnections(); return new Promise(resolve => server.close(resolve)); });
  return `http://127.0.0.1:${server.address().port}`;
}

test("Main Hub's server key reads the handles feed, GET/HEAD only", async t => {
  const base = await start(t);
  for (const method of ["GET", "HEAD"]) {
    for (const suffix of ["?handles=OpenAI", "/?handles=OpenAI"]) {
      assert.equal((await fetch(base + "/api/x/handles" + suffix, { method, headers: { "x-admin-key": KEY } })).status, 200);
    }
  }
  for (const method of ["POST", "PUT", "DELETE"]) {
    assert.equal((await fetch(base + "/api/x/handles", { method, headers: { "x-admin-key": KEY } })).status, 401, method);
  }
});

test("without the header, or with the key in the query string, it stays locked", async t => {
  const base = await start(t);
  for (const headers of [{}, { "x-admin-key": "wrong" }, { Authorization: `Bearer ${KEY}` }]) {
    assert.equal((await fetch(base + "/api/x/handles?handles=OpenAI", { headers })).status, 401);
  }
  assert.equal((await fetch(base + "/api/x/handles?handles=OpenAI&key=" + KEY)).status, 401);
});

test("the exemption opens no neighbouring X routes, and fails closed without a key", async t => {
  const base = await start(t);
  for (const path of ["/api/x/handles/OpenAI", "/api/x/accounts/config", "/api/x/templates", "/api/x/diagnostics"]) {
    assert.equal((await fetch(base + path, { headers: { "x-admin-key": KEY } })).status, 401, path);
  }
  const closed = await start(t, "");
  assert.equal((await fetch(closed + "/api/x/handles?handles=OpenAI", { headers: { "x-admin-key": KEY } })).status, 401);
});
