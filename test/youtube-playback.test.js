"use strict";

// Cross-device resume: the store, the owner route YouTube Intelligence uses,
// the key-guarded route Archaeo uses, and the browser tracker.

const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const fs = require("node:fs");

const SITE_PASSWORD = "playback-site-password";
const SYNC_KEY = "playback-sync-key-for-tests";
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "md-playback-routes-"));
process.env.MARKET_DASHBOARD_LOGIN_PASSWORD = SITE_PASSWORD;
process.env.YOUTUBE_PLAYBACK_SYNC_KEY = SYNC_KEY;
delete process.env.ADMIN_API_KEY;
delete process.env.PUBLIC_FEED_ORIGINS;

const { createApp } = require("../src/app");
const { YoutubePlaybackStore } = require("../src/services/youtube-playback");
const YoutubeResume = require("../public/assets/js/youtube-resume.js");

const VIDEO = "dQw4w9WgXcQ";
const OTHER = "abcdefghijk";

function newStore(options = {}) {
  return new YoutubePlaybackStore({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), "md-playback-")), logger: { error() {} }, ...options });
}

test("the store saves, reads back, and forgets finished or barely-started videos", () => {
  const store = newStore();
  assert.deepEqual(store.get(VIDEO), { videoId: VIDEO, seconds: 0, duration: 0, updatedAt: null });

  const saved = store.save(VIDEO, { seconds: 754.6, duration: 3600 });
  assert.equal(saved.seconds, 754);
  assert.equal(store.get(VIDEO).seconds, 754);
  assert.equal(store.get(VIDEO).duration, 3600);

  store.save(VIDEO, { seconds: 3590, duration: 3600 });
  assert.equal(store.get(VIDEO).seconds, 0, "watched to the end starts over");

  store.save(VIDEO, { seconds: 900, duration: 3600 });
  store.save(VIDEO, { seconds: 2, duration: 3600 });
  assert.equal(store.get(VIDEO).seconds, 0, "rewound to the start starts over");
});

test("the store rejects bad input and keeps only the most recent videos", () => {
  const store = newStore({ maxEntries: 2 });
  assert.throws(() => store.get("../etc"), { statusCode: 400 });
  assert.throws(() => store.save(VIDEO, { seconds: -1 }), { statusCode: 400 });
  assert.throws(() => store.save(VIDEO, { seconds: "soon" }), { statusCode: 400 });

  store.save("aaaaaaaaaaa", { seconds: 100 });
  store.save("bbbbbbbbbbb", { seconds: 100 });
  store.save("aaaaaaaaaaa", { seconds: 200 });
  store.save("ccccccccccc", { seconds: 100 });
  assert.equal(store.get("bbbbbbbbbbb").seconds, 0, "least recently saved is dropped");
  assert.equal(store.get("aaaaaaaaaaa").seconds, 200);
  assert.equal(store.get("ccccccccccc").seconds, 100);
});

test("migrates resume data and imports legacy opens independently of completion and saves", () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "md-viewing-migration-"));
  const updatedAt = new Date(Date.now() - 1000).toISOString();
  fs.writeFileSync(path.join(dataDir, "youtube-playback.json"), JSON.stringify({
    version: 1, positions: { [VIDEO]: { seconds: 300, duration: 1000, updatedAt } },
  }));
  const store = newStore({ dataDir });
  store.importLegacy([VIDEO, OTHER]);
  assert.equal(store.list().find((item) => item.videoId === OTHER).viewingStatus, "unwatched");
  assert.equal(store.list().find((item) => item.videoId === VIDEO).completionPercent, 30);
  store.update(VIDEO, { action: "save", video: { title: "Example" } });
  store.update(VIDEO, { action: "summary-read" });
  assert.equal(store.get(VIDEO).seconds, 300);
  store.update(VIDEO, { action: "watched" });
  store.save(VIDEO, { seconds: 12, duration: 1000, sampledAt: updatedAt });
  const [entry] = newStore({ dataDir }).list();
  assert.equal(entry.viewingStatus, "completed");
  assert.equal(entry.saved, true);
  assert.equal(entry.summaryRead, true);
  assert.equal(entry.completionPercent, 100);
  store.update(VIDEO, { action: "unwatched" });
  assert.equal(store.list()[0].saved, true);
  assert.equal(store.list()[0].viewingStatus, "unwatched");
});

let server;
let base;
let cookie;

test.before(async () => {
  server = http.createServer(createApp());
  await new Promise((resolve) => server.listen(0, resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  const login = await fetch(`${base}/auth/login`, {
    method: "POST",
    redirect: "manual",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ password: SITE_PASSWORD, returnTo: "/" }),
  });
  cookie = login.headers.get("set-cookie").split(";")[0];
});

test.after(() => new Promise((resolve) => server.close(resolve)));

test("YouTube Intelligence's playback route needs the owner session", async () => {
  const anonymous = await fetch(`${base}/api/youtube/playback/${VIDEO}`, { headers: { Accept: "application/json" } });
  assert.equal(anonymous.status, 401);

  const headers = { Cookie: cookie, "Content-Type": "application/json" };
  const saved = await fetch(`${base}/api/youtube/playback/${VIDEO}`, { method: "POST", headers, body: JSON.stringify({ seconds: 321, duration: 1200 }) });
  assert.equal(saved.status, 200);
  const read = await fetch(`${base}/api/youtube/playback/${VIDEO}`, { headers });
  assert.equal(read.headers.get("cache-control"), "no-store");
  assert.equal((await read.json()).seconds, 321);

  const bad = await fetch(`${base}/api/youtube/playback/too-short`, { headers });
  assert.equal(bad.status, 400);
});

test("viewing library and updates require the owner session and are shared across requests", async () => {
  const endpoint = `${base}/api/youtube/playback`;
  const headers = { Accept: "application/json", "Content-Type": "application/json" };
  const action = { method: "PATCH", headers, body: JSON.stringify({ action: "save", video: { title: "Library item" } }) };
  assert.equal((await fetch(endpoint, { headers })).status, 401);
  assert.equal((await fetch(`${endpoint}/${OTHER}`, action)).status, 401);
  assert.equal((await fetch(`${endpoint}/${OTHER}`, { ...action, headers: { ...headers, Cookie: cookie } })).status, 200);
  const { videos } = await (await fetch(endpoint, { headers: { ...headers, Cookie: cookie } })).json();
  const item = videos.find((row) => row.videoId === OTHER);
  assert.equal(item.saved, true);
  assert.equal(item.viewingStatus, "unwatched");
  assert.equal(item.title, "Library item");
});

test("Archaeo's route shares the same positions, behind the sync key", async () => {
  const origin = { Origin: "https://archaeo.example" };
  const noKey = await fetch(`${base}/api/public-playback/${VIDEO}`, { headers: origin });
  assert.equal(noKey.status, 401);
  assert.equal(noKey.headers.get("access-control-allow-origin"), "*");

  const wrong = await fetch(`${base}/api/public-playback/${VIDEO}`, { headers: { ...origin, "X-Playback-Key": "guess" } });
  assert.equal(wrong.status, 401);

  const preflight = await fetch(`${base}/api/public-playback/${VIDEO}`, { method: "OPTIONS", headers: origin });
  assert.equal(preflight.status, 204);
  assert.match(preflight.headers.get("access-control-allow-headers"), /X-Playback-Key/);
  assert.match(preflight.headers.get("access-control-allow-methods"), /POST/);

  const keyed = { ...origin, "X-Playback-Key": SYNC_KEY, "Content-Type": "application/json" };
  const read = await (await fetch(`${base}/api/public-playback/${VIDEO}`, { headers: keyed })).json();
  assert.equal(read.seconds, 321, "sees the position YouTube Intelligence saved");

  const saved = await fetch(`${base}/api/public-playback/${VIDEO}`, { method: "POST", headers: keyed, body: JSON.stringify({ seconds: 600, duration: 1200 }) });
  assert.equal(saved.status, 200);
  const back = await (await fetch(`${base}/api/youtube/playback/${VIDEO}`, { headers: { Cookie: cookie } })).json();
  assert.equal(back.seconds, 600, "and YouTube Intelligence sees Archaeo's save");
});

test("the key does not unlock any other route", async () => {
  const other = await fetch(`${base}/api/youtube/playback/${VIDEO}`, { headers: { Accept: "application/json", "X-Playback-Key": SYNC_KEY } });
  assert.equal(other.status, 401);
});

function memoryStorage() {
  const data = {};
  return { getItem: (k) => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = String(v); } };
}

function fakeServer() {
  const positions = {};
  const posts = [];
  return {
    posts,
    positions,
    fetch: async (url, init = {}) => {
      const id = url.split("/").pop();
      if (init.method === "POST") {
        const body = JSON.parse(init.body);
        posts.push(body);
        positions[id] = { seconds: body.seconds, duration: body.duration, updatedAt: new Date().toISOString() };
        return { ok: true, json: async () => positions[id] };
      }
      return { ok: true, json: async () => positions[id] || { seconds: 0, duration: 0, updatedAt: null } };
    },
  };
}

test("the tracker saves while playing and on pause, never the 0:00 the embed reports while loading", async () => {
  const remote = fakeServer();
  const resume = YoutubeResume.create({ url: (id) => `/p/${id}`, storage: memoryStorage(), fetch: remote.fetch });

  resume.begin(VIDEO, 0);
  resume.report({ event: "infoDelivery", info: { currentTime: 0, duration: 1800, playerState: -1 } });
  assert.equal(remote.posts.length, 0, "nothing saved before playback starts");

  resume.report({ event: "onStateChange", info: 1 });
  resume.report({ event: "infoDelivery", info: { currentTime: 4 } });
  resume.report({ event: "infoDelivery", info: { currentTime: 12.4 } });
  assert.deepEqual(remote.posts.at(-1), { seconds: 12, duration: 1800 });
  resume.report({ event: "infoDelivery", info: { currentTime: 15 } });
  assert.equal(remote.posts.length, 1, "no save for every tick");
  resume.report({ event: "infoDelivery", info: { currentTime: 95, playerState: 2 } });
  assert.deepEqual(remote.posts.at(-1), { seconds: 95, duration: 1800 }, "pause saves at once");

  assert.equal(await resume.lookup(VIDEO), 95);
  assert.equal(await resume.lookup(OTHER), 0);
});

test("another device resumes from the server; a resumed video does not overwrite its spot while loading", async () => {
  const remote = fakeServer();
  remote.positions[VIDEO] = { seconds: 500, duration: 1800, updatedAt: new Date().toISOString() };
  const resume = YoutubeResume.create({ url: (id) => `/p/${id}`, storage: memoryStorage(), fetch: remote.fetch });

  const start = await resume.lookup(VIDEO);
  assert.equal(start, 500);
  resume.begin(VIDEO, start);
  resume.report({ event: "infoDelivery", info: { currentTime: 0, duration: 1800 } });
  resume.end();
  assert.equal(remote.positions[VIDEO].seconds, 500);
});

test("with the server down the local copy still resumes", async () => {
  const storage = memoryStorage();
  const failing = async () => { throw new Error("offline"); };
  const resume = YoutubeResume.create({ url: (id) => `/p/${id}`, storage, fetch: failing });
  resume.begin(VIDEO, 0);
  resume.report({ event: "onStateChange", info: 1 });
  resume.report({ event: "infoDelivery", info: { currentTime: 240, duration: 1800 } });
  resume.end();
  assert.equal(await resume.lookup(VIDEO), 240);
  assert.equal(YoutubeResume.formatTime(3725), "1:02:05");
});

test("position() reports where the tracked video is, or where it started", () => {
  const resume = YoutubeResume.create({ url: (id) => `/p/${id}`, storage: memoryStorage(), fetch: null });
  assert.equal(resume.position(), 0);
  resume.begin(VIDEO, 300);
  assert.equal(resume.position(), 300, "before it plays: the start point");
  resume.report({ event: "onStateChange", info: 1 });
  resume.report({ event: "infoDelivery", info: { currentTime: 412.7, duration: 1800 } });
  assert.equal(resume.position(), 412);
});

test("a resumed video that briefly reports 0:00 while jumping to its spot does not erase it", () => {
  const remote = fakeServer();
  const resume = YoutubeResume.create({ url: (id) => `/p/${id}`, storage: memoryStorage(), fetch: remote.fetch });
  resume.begin(VIDEO, 754);
  resume.report({ event: "infoDelivery", info: { currentTime: 0.2, duration: 1800, playerState: 1 } });
  resume.report({ event: "infoDelivery", info: { currentTime: 0.3, playerState: 2 } });
  assert.equal(remote.posts.length, 0);
  resume.report({ event: "infoDelivery", info: { currentTime: 760, playerState: 1 } });
  resume.report({ event: "infoDelivery", info: { currentTime: 1800, playerState: 0 } });
  assert.deepEqual(remote.posts.at(-1), { seconds: 1800, duration: 1800 }, "finishing still clears it on the server");
});
