"use strict";

const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const html = fs.readFileSync(path.join(__dirname, "..", "public", "reporter.html"), "utf8");

test("Reporter Room shows four desks, master news, and ShareClaw controls", () => {
  for (const section of ["geopolitics", "economics", "markets", "crypto"]) {
    assert.match(html, new RegExp(`data-tab=["']${section}["']`));
  }
  assert.match(html, /Master News/);
  assert.match(html, /ShareClaw/);
  assert.match(html, /data-master-limit="5"/);
  assert.match(html, /data-master-limit="10"/);
});

test("page load remains read-only and Run Now never broadcasts", () => {
  const loadBody = html.match(/function loadReport\(\) \{([\s\S]*?)\n    \}/);
  assert.ok(loadBody);
  assert.match(loadBody[1], /fetch\('\/api\/daily-report\?/);
  assert.doesNotMatch(loadBody[1], /\/generate/);

  const runBody = html.match(/function runNewsroomNow\(\) \{([\s\S]*?)\n    \}/);
  assert.ok(runBody);
  assert.match(runBody[1], /\/api\/newsroom\/cycles\/run/);
  assert.match(runBody[1], /deliver: false/);
  assert.doesNotMatch(runBody[1], /\/broadcast/);
});

test("Master News renders the stored server ranking instead of interleaving desks", () => {
  // The old client-side interleave and title dedupe are gone.
  assert.doesNotMatch(html, /function masterStories\(/);
  assert.doesNotMatch(html, /function isNearDuplicate\(/);

  const loadBody = html.match(/function loadMasterNews\(\) \{([\s\S]*?)\n    \}/);
  assert.ok(loadBody);
  assert.match(loadBody[1], /fetch\('\/api\/daily-report\/master'\)/);
  assert.doesNotMatch(loadBody[1], /generate|broadcast|AdminKey/);

  const renderBody = html.match(/function renderMasterNews\(\) \{([\s\S]*?)\n    \}/);
  assert.ok(renderBody);
  // Top 5 comes from the same stored Top 10.
  assert.match(renderBody[1], /masterLimit === 5 \? snapshot\.top5 : snapshot\.top10/);
  // Loading, error and empty states.
  assert.match(renderBody[1], /Loading Master News/);
  assert.match(renderBody[1], /could not be loaded/);
  assert.match(renderBody[1], /appears when saved desk reports are available/);

  const storyBody = html.match(/function masterStoryHtml\(story\) \{([\s\S]*?)\n    \}/);
  assert.ok(storyBody);
  for (const field of ["story.importance", "story.assets", "story.whyItMatters", "story.collectedAt", "story.sources", "story.categoryLabel"]) {
    assert.ok(storyBody[1].includes(field) || html.includes(`masterSourcesHtml(${field})`), `${field} should render`);
  }
});

test("ShareClaw is shown as verified only when the agent route check passed", () => {
  const body = html.match(/function renderNewsroomHealth\(data\) \{([\s\S]*?)\n    \}/);
  assert.ok(body);
  assert.match(body[1], /agent\.verified/);
  assert.match(body[1], /'Agent unverified'/);
  // The old panel turned green and said "Online" whenever /health answered.
  assert.doesNotMatch(body[1], /classList\.add\('online'\)/);
  for (const id of ["shareclawBackend", "shareclawAgent", "shareclawCycleState", "shareclawLastSuccess", "shareclawUsage"]) {
    assert.match(html, new RegExp(`id="${id}"`));
  }
});

test("Run Now distinguishes complete, partial and skipped generation and never claims delivery", () => {
  const runBody = html.match(/function runNewsroomNow\(\) \{([\s\S]*?)\n    \}/);
  assert.ok(runBody);
  assert.match(runBody[1], /another-cycle-running/);
  assert.match(runBody[1], /Partially completed/);
  assert.match(runBody[1], /Nothing was broadcast/);
  assert.doesNotMatch(runBody[1], /deliver: true/);
});

test("Broadcast availability counts only the four news desks", () => {
  // Emerging Tokens is stored under its own backend section and is never a
  // desk; the old token page now redirects, so the Reporter Room has no tab for it.
  assert.doesNotMatch(html, /TOKENS_TAB/);
  assert.match(html, /var sectionOrder = \['geopolitics', 'economics', 'markets', 'crypto'\];/);
  assert.match(html, /var ready = hasDeskContent\(reportData\);/);
});
