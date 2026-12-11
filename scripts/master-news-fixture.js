#!/usr/bin/env node
"use strict";

/**
 * Print how Master News ranks the representative fixture, factor by factor.
 *
 *   node scripts/master-news-fixture.js            # default weights
 *   MASTER_NEWS_WEIGHTS='{"freshness":0.4}' node scripts/master-news-fixture.js
 *
 * No network, no AI call and no data directory: it runs the same pure
 * pipeline the server stores snapshots from, over test/fixtures/master-news-desks.js.
 * The same input always prints the same snapshot id and the same order.
 */

const { buildMasterNews, parseWeights } = require("../src/services/master-news");
const { generations } = require("../test/fixtures/master-news-desks");

const snapshot = buildMasterNews(generations, { weights: parseWeights(process.env.MASTER_NEWS_WEIGHTS) });

console.log(`snapshot ${snapshot.id} (${snapshot.rankingVersion}), as of ${snapshot.asOf}`);
console.log(`weights ${JSON.stringify(snapshot.weights)}`);
console.log(`counts  ${JSON.stringify(snapshot.counts)}\n`);

snapshot.stories.forEach((story) => {
  console.log(`#${story.rank}  score ${story.score.toFixed(4)}  [${story.sections.join("+")}]  ${story.headline}`);
  Object.entries(story.factors).forEach(([factor, value]) => {
    const weight = snapshot.weights[factor];
    console.log(`      ${factor.padEnd(19)} ${value.toFixed(2)} × ${weight.toFixed(2)} = ${(value * weight).toFixed(4)}`);
  });
  console.log(`      assets   ${story.assets.map((asset) => `${asset.asset} ("${asset.evidence}", ${asset.basis})`).join(", ") || "none"}`);
  console.log(`      sources  ${story.sources.map((source) => `${source.domain} (tier ${source.tier})`).join(", ") || "none"}`);
  if (story.mergeReasons.length) {
    console.log(`      merged   ${story.mergeReasons.map((merge) => merge.reason).join(", ")}`);
  }
  console.log(`      why      ${story.whyItMatters}\n`);
});
