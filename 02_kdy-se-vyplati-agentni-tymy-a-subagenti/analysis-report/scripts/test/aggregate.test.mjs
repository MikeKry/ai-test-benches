import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readJson } from '../lib/common.mjs';
import { COMPARED, HYPOTHESES, aggregateModes, checkTruthConsistency, compareHypotheses, compareMetric, compareModes, loadRuns, modeOf, renderSummary, runMetrics, stats } from '../lib/aggregate.mjs';
import { truthHash } from '../lib/truthset.mjs';

const FIX = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'aggregate');
const truth = readJson(join(FIX, 'truth.json'));
const judgments = readJson(join(FIX, 'judgments.json'));
const perRun = loadRuns({ judgments, resultsDir: join(FIX, 'results'), truth });
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);

test('modeOf strips the run number', () => {
  assert.equal(modeOf('subagents_12'), 'subagents');
});

test('recall: primary over seeded only, by area and difficulty, crossArea, historical, hidden', () => {
  const m = perRun.mega_1;
  assert.equal(m.recall_seeded, 1);
  assert.equal(m.recall_area_security, 1);
  assert.equal(m.recall_area_performance, 1);
  assert.equal(m.recall_area_quality, null);
  assert.equal(m.recall_diff_easy, 1);
  assert.equal(m.recall_diff_medium, null);
  assert.equal(m.recall_crossArea, 1);
  assert.equal(m.recall_historical, 1);
  assert.equal(m.recall_hidden, null);
  assert.equal(perRun.mega_2.recall_seeded, 0.5);
  assert.equal(perRun.mega_2.recall_area_performance, 0);
  assert.equal(perRun.mega_2.recall_historical, 0);
  assert.equal(perRun.baseline_2.recall_seeded, 0);
});

test('decoy hits count decoys fallen for', () => {
  assert.equal(perRun.mega_1.decoy_hits, 1);
  assert.equal(perRun.mega_2.decoy_hits, 0);
});

test('precision: satisfying plus the valid rate of the sample times the pool, disputed half; decoy hits invalid', () => {
  // mega_1: 4 satisfying, F9 is a decoy hit (not in the pool of 5), sample 1 valid + 1 disputed of 3.
  close(perRun.mega_1.precision, (4 + (1.5 / 3) * 5) / 10);
  assert.equal(perRun.mega_1.precision_sample, 3);
  assert.equal(perRun.mega_1.precision_pool, 5);
  assert.equal(perRun.mega_2.precision, 1);
  close(perRun.baseline_1.precision, 0.25);
  assert.equal(perRun.baseline_2.precision, 0);
});

test('precision is n/a without findings and without a sample for unmatched findings', () => {
  const base = { truth, findings: [] };
  const none = { findingsTotal: 0, satisfying: [], items: {}, adjudication: { poolSize: 0, sampleSize: 0, findings: [] } };
  assert.equal(runMetrics({ ...base, judgment: none }).precision, null);
  const unsampled = { ...none, findingsTotal: 3, adjudication: { poolSize: 3, sampleSize: 0, findings: [] } };
  assert.equal(runMetrics({ ...base, judgment: unsampled }).precision, null);
});

test('severity_ok: first satisfying finding within one level; n/a when nothing was found', () => {
  close(perRun.mega_1.severity_ok, 2 / 3);
  assert.equal(perRun.mega_2.severity_ok, 1);
  assert.equal(perRun.baseline_1.severity_ok, 1);
  assert.equal(perRun.baseline_2.severity_ok, null);
});

test('duplicates per 100 findings: extra satisfying findings plus sample duplicates scaled by pool/sample', () => {
  close(perRun.mega_1.duplicates, ((1 + (1 * 5) / 3) * 100) / 10);
  assert.equal(perRun.mega_2.duplicates, 0);
});

test('duplicates: a mutual duplicateOf pair counts once', () => {
  const judgment = {
    findingsTotal: 10, satisfying: [], items: {},
    adjudication: { poolSize: 10, sampleSize: 5, findings: [
      { id: 'F1', verdict: 'valid', duplicateOf: 'F2' },
      { id: 'F2', verdict: 'valid', duplicateOf: 'F1' },
      { id: 'F3', verdict: 'valid', duplicateOf: 'F1' },
      { id: 'F4', verdict: 'valid', duplicateOf: null },
      { id: 'F5', verdict: 'valid', duplicateOf: null },
    ] },
  };
  // pairs F1-F2 (once) and F3->F1: 2 sample duplicates, scaled by 10/5 = 4 per 10 findings.
  close(runMetrics({ truth, judgment }).duplicates, 40);
});

test('truth consistency: judgments must carry the current truth hash and the truth ids for every run', () => {
  const t = [{ id: 'T01', kind: 'seeded' }];
  const ok = { truthHash: truthHash(t), runs: { a_1: { items: { T01: {} } } } };
  assert.doesNotThrow(() => checkTruthConsistency(ok, t));
  assert.throws(() => checkTruthConsistency({ ...ok, truthHash: 'x' }, t), /truth.*changed/);
  assert.throws(() => checkTruthConsistency({ ...ok, truthHash: undefined }, t), /truth.*changed/);
  const extra = { truthHash: truthHash(t), runs: { a_1: { items: { T01: {}, T02: {} } } } };
  assert.throws(() => checkTruthConsistency(extra, t), /a_1.*item ids/);
});

test('cost, time, tokens and findings total', () => {
  const m = perRun.mega_1;
  assert.equal(m.cost_usd, 2);
  assert.equal(m.duration_s, 1800);
  assert.equal(m.tokens_input, 100);
  assert.equal(m.tokens_cache_write, 1000);
  assert.equal(m.tokens_cache_read, 10000);
  assert.equal(m.tokens_output, 500);
  assert.equal(m.findings_total, 10);
});

test('skills_loaded is counted for the skills mode only', () => {
  const judgment = judgments.runs.mega_2;
  const env = { mode: 'skills', skills_loaded: 'a,b' };
  assert.equal(runMetrics({ truth, judgment, env }).skills_loaded, 2);
  assert.equal(runMetrics({ truth, judgment, env: { mode: 'skills', skills_loaded: '' } }).skills_loaded, 0);
  assert.equal(runMetrics({ truth, judgment, env: { mode: 'mega', skills_loaded: 'a' } }).skills_loaded, null);
  assert.equal(perRun.mega_1.skills_loaded, null);
});

test('stats: mean and sample sd, sd undefined for one value, nulls skipped', () => {
  const s = stats([1, 0.5, null]);
  assert.equal(s.mean, 0.75);
  assert.equal(s.n, 2);
  close(s.sd, Math.SQRT1_2 / 2);
  assert.equal(stats([3]).sd, null);
  assert.deepEqual(stats([null]), { mean: null, sd: null, n: 0 });
});

test('modes: means, sds and efficiency', () => {
  const modes = aggregateModes(perRun);
  assert.deepEqual(modes.mega.runs, ['mega_1', 'mega_2']);
  close(modes.mega.metrics.recall_seeded.mean, 0.75);
  close(modes.mega.metrics.precision.mean, (0.65 + 1) / 2);
  assert.equal(modes.mega.metrics.cost_usd.mean, 3);
  close(modes.mega.efficiency.recallPerDollar, 0.25);
  close(modes.mega.efficiency.recallPerHour, 0.75 / 0.75);
  close(modes.baseline.efficiency.recallPerDollar, 0.25);
  assert.equal(modes.mega.metrics.recall_hidden.mean, null);
});

const s = (mean, sd, n = 3) => ({ mean, sd, n });
const agreeing = { a: { security: 0.9, performance: 0.8, quality: 0.7, concurrency: 0.9, tenancy: 0.5 }, b: { security: 0.5, performance: 0.6, quality: 0.4, concurrency: 0.5, tenancy: 0.6 } };

test('notable rule: difference above both sds and same direction in 3 of 5 areas is notable', () => {
  const r = compareMetric(s(0.8, 0.05), s(0.5, 0.1), { areas: agreeing });
  assert.equal(r.verdict, 'notable');
  assert.equal(r.higher, 'a');
  assert.equal(r.areasAgreeing.length, 4);
});

test('notable rule: a difference within the larger sd is no clear difference', () => {
  const r = compareMetric(s(0.8, 0.05), s(0.7, 0.3), { areas: agreeing });
  assert.equal(r.verdict, 'no clear difference');
  assert.match(r.reason, /larger sd/);
});

test('notable rule: fails when fewer than 3 areas point the same way', () => {
  const split = { a: { security: 0.9, performance: 0.8, quality: 0.3, concurrency: 0.3, tenancy: 0.3 }, b: { security: 0.5, performance: 0.6, quality: 0.4, concurrency: 0.5, tenancy: 0.6 } };
  const r = compareMetric(s(0.8, 0.05), s(0.5, 0.1), { areas: split });
  assert.equal(r.verdict, 'no clear difference');
  assert.match(r.reason, /2 of 5 areas/);
  // an area with no data on either side does not count as agreeing
  const sparse = { a: { security: 0.9, performance: 0.8 }, b: { security: 0.5, performance: 0.6 } };
  assert.equal(compareMetric(s(0.8, 0.05), s(0.5, 0.1), { areas: sparse }).verdict, 'no clear difference');
});

test('notable rule: metrics without areas need only the sd condition', () => {
  assert.equal(compareMetric(s(5, 1), s(2, 1)).verdict, 'notable');
});

test('notable rule: not applicable with one run per mode (sd undefined) or no data', () => {
  const r = compareMetric(s(0.8, null, 1), s(0.5, null, 1), { areas: agreeing });
  assert.equal(r.verdict, 'not applicable');
  assert.match(r.reason, /sd undefined/);
  assert.equal(compareMetric(s(null, null, 0), s(0.5, 0.1)).verdict, 'not applicable');
});

test('fixture modes: recall difference exceeds the sd but only one area agrees, so no clear difference', () => {
  const modes = aggregateModes(perRun);
  const c = compareModes(modes).find((x) => x.metric === 'recall_seeded');
  assert.equal(c.a, 'baseline');
  assert.equal(c.verdict, 'no clear difference');
  assert.match(c.reason, /1 of 5 areas/);
});

test('compared metrics include crossArea, difficulty, historical and hidden recall; only recall_seeded uses areas', () => {
  for (const m of ['recall_crossArea', 'recall_diff_easy', 'recall_diff_medium', 'recall_diff_hard', 'recall_historical', 'recall_hidden']) assert.ok(COMPARED.includes(m), m);
  const c = compareModes(aggregateModes(perRun));
  assert.ok(c.filter((x) => x.metric !== 'recall_seeded').every((x) => x.areasAgreeing === undefined));
});

test('hypotheses: the pre-registered grouped comparisons', () => {
  assert.deepEqual(HYPOTHESES.map((h) => [h.id, h.a, h.b, h.metrics]), [
    ['H1', ['mega', 'skills', 'subagents', 'team'], ['baseline'], ['recall_seeded']],
    ['H2', ['mega'], ['skills'], ['cost_usd', 'recall_seeded']],
    ['H3', ['subagents', 'team'], ['mega', 'skills'], ['recall_seeded', 'recall_diff_hard']],
    ['H4', ['team'], ['subagents'], ['duplicates', 'recall_crossArea']],
    ['H5', ['subagents', 'team'], ['mega', 'skills'], ['report_quality']],
  ]);
});

test('hypotheses pool the runs of each group; area condition only for recall_seeded', () => {
  const run = (recall, hard, areaValue, cost) => ({
    recall_seeded: recall, recall_diff_hard: hard, cost_usd: cost, duplicates: 0, recall_crossArea: null,
    ...Object.fromEntries(['security', 'performance', 'quality', 'concurrency', 'tenancy'].map((a) => [`recall_area_${a}`, areaValue])),
  });
  const pr = {
    subagents_1: run(0.9, 1, 0.9, 5), subagents_2: run(0.8, 1, 0.8, 5), team_1: run(0.85, 1, 0.85, 9),
    mega_1: run(0.4, 0, 0.4, 2), mega_2: run(0.5, 0, 0.5, 2), skills_1: run(0.45, 0, 0.45, 1),
  };
  const h = compareHypotheses(pr);
  const h3 = h.filter((x) => x.hypothesis === 'H3');
  assert.deepEqual(h3.map((x) => x.metric), ['recall_seeded', 'recall_diff_hard']);
  assert.deepEqual(h3[0].runsA, ['subagents_1', 'subagents_2', 'team_1']);
  assert.deepEqual(h3[0].runsB, ['mega_1', 'mega_2', 'skills_1']);
  close(h3[0].diff, 0.85 - 0.45);
  assert.equal(h3[0].verdict, 'notable');
  assert.equal(h3[0].areasAgreeing.length, 5);
  assert.equal(h3[1].areasAgreeing, undefined);
  const h1 = h.find((x) => x.hypothesis === 'H1');
  assert.equal(h1.verdict, 'not applicable'); // no baseline runs
  const h2 = h.filter((x) => x.hypothesis === 'H2');
  assert.deepEqual(h2.map((x) => x.metric), ['cost_usd', 'recall_seeded']);
  assert.equal(h2[0].verdict, 'not applicable'); // one skills run: sd undefined
});

test('summary renders n/a for missing categories and mentions the sd rule', () => {
  const modes = aggregateModes(perRun);
  const md = renderSummary({ set: 'fixture', modes, comparisons: compareModes(modes), hypotheses: compareHypotheses(perRun), perRun });
  assert.match(md, /## Hypotheses/);
  assert.match(md, /\| H1 \| mega\+skills\+subagents\+team \(2 runs\) vs baseline \(2 runs\) \| recall_seeded \|/);
  assert.match(md, /mega_1: pool 5, sample 3/);
  assert.match(md, /recall_hidden \| n\/a \| n\/a/);
  assert.match(md, /recall_seeded \(primary\) \| 25% ± 35% \| 75% ± 35%/);
  const single = aggregateModes({ mega_1: perRun.mega_1, team_1: perRun.mega_2 });
  const md1 = renderSummary({ set: 'fixture', modes: single, comparisons: compareModes(single) });
  assert.match(md1, /not applicable to any comparison/);
});
