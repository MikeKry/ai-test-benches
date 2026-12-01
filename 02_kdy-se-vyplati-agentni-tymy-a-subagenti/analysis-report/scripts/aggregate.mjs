#!/usr/bin/env node
// Metrics per run and mode, notable rule, summary.md and summary.json of a set.
// Usage: node scripts/aggregate.mjs [set]      (set defaults to REVIEW_SET, then test)
// Reads <review-dir>/judgments.json, <review-dir>/report/judged.json and results/<set>/<run>/; writes results/<set>/summary.md and summary.json.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, fail, readJson } from './lib/common.mjs';
import { loadTruth } from './lib/truthset.mjs';
import { aggregateModes, checkTruthConsistency, compareHypotheses, compareModes, loadRuns, renderSummary } from './lib/aggregate.mjs';
import { isMain, reviewDir } from './review/common.mjs';

if (isMain(import.meta.url)) {
  const set = process.argv[2] || process.env.REVIEW_SET || 'test';
  const judgments = readJson(join(reviewDir(set), 'judgments.json'));
  if (!judgments) fail(`missing ${join(reviewDir(set), 'judgments.json')}; run scripts/review/collect.mjs first`);
  const resultsDir = join(ROOT, 'results', set);
  const truth = loadTruth(set);
  try {
    checkTruthConsistency(judgments, truth);
  } catch (e) {
    fail(e.message);
  }
  const reports = readJson(join(reviewDir(set), 'report', 'judged.json'));
  if (!reports) console.error(`WARNING: no ${join(reviewDir(set), 'report', 'judged.json')}; report quality is n/a (run report-packets, judge.sh report, collect.mjs report)`);
  const perRun = loadRuns({ judgments, resultsDir, truth, reports });
  const modes = aggregateModes(perRun);
  const comparisons = compareModes(modes);
  const hypotheses = compareHypotheses(perRun);
  const judge = judgments.judge ?? null;
  writeFileSync(join(resultsDir, 'summary.json'), JSON.stringify({ set, truthHash: judgments.truthHash, perRun, modes, comparisons, hypotheses, judge }, null, 2) + '\n');
  writeFileSync(join(resultsDir, 'summary.md'), renderSummary({ set, modes, comparisons, hypotheses, perRun, judge }));
  console.log(`summary of ${Object.keys(perRun).length} runs in ${join(resultsDir, 'summary.md')}`);
}
