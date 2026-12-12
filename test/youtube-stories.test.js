"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { build } = require("../public/assets/js/youtube-stories");

function video(id, title, channel, day = 2, category = "AI") {
  return { video: { id, title, publishedAt: `2026-12-0${day}T12:00:00Z` }, channelHandle: channel, channelCategory: category };
}

test("groups closely matched events and counts distinct channels", () => {
  const announcement = "OpenAI launches Atlas 5 reasoning model";
  const stories = build([
    video("aaaaaaaaaaa", announcement, "alpha"),
    video("bbbbbbbbbbb", announcement + " demo", "alpha"),
    video("ccccccccccc", announcement + " capabilities", "beta"),
    video("ddddddddddd", "OpenAI publishes accessibility research", "gamma"),
    video("eeeeeeeeeee", "OpenAI launches Atlas 6 reasoning model", "delta"),
    video("fffffffffff", announcement, "epsilon", 6),
    video("ggggggggggg", announcement, "zeta", 2, "Markets"),
  ].sort((a, b) => b.video.publishedAt.localeCompare(a.video.publishedAt)), {}, null, {}, "covered");
  assert.equal(stories.length, 5);
  assert.equal(stories[0].members.length, 3);
  assert.equal(stories[0].covered, 2);
});

test("retains a story ID across rebuilds, preserves originals, and respects manual splits", () => {
  const a = video("aaaaaaaaaaa", "Apple releases Vision Pro headset software", "alpha");
  const b = video("bbbbbbbbbbb", a.video.title, "beta", 3);
  const history = {};
  const initial = build([a], {}, null, history, "newest")[0];
  history.read[initial.id] = initial.latest;
  const rebuilt = build([b, a], {}, null, history, "updated")[0];
  assert.equal(rebuilt.id, initial.id);
  assert.equal(rebuilt.read, false, "new coverage reopens a story");
  assert.equal(build([b], {}, null, history, "newest")[0].id, initial.id);
  history.isolated[b.video.id] = true;
  history.membership[b.video.id] = "separate-" + b.video.id;
  const separated = build([b, a], {}, null, history, "covered");
  assert.equal(separated.length, 2);
  assert.equal(separated.find((story) => story.members[0] === a).read, true);
  assert.equal(new Set(separated.map((story) => story.id)).size, 2);
});
