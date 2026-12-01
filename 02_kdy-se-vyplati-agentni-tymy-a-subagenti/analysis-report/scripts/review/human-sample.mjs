#!/usr/bin/env node
// Draws the human check sample of the blind judge (pre-registered, Task 7):
//   - 10 % of the found-packet decisions (rounded up), half found=true / half found=false
//     (decoys: fellForDecoy), seeded;
//   - every adjudication verdict "disputed";
//   - 10 random adjudication verdicts (from the rest);
//   - 5 report pairs (two runs of the same round with different report-quality scores; which report is better).
// Writes <review-dir>/human/sample.json. The sample holds run codes only, never mode names.
// Usage: REVIEW_SET=<set> node scripts/review/human-sample.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readJson } from '../lib/common.mjs';
import { byFindingId, isMain, reviewDir, reviewSet, seededShuffle } from './common.mjs';

export const FOUND_SHARE = 0.1;
export const RANDOM_ADJUDICATIONS = 10;
export const REPORT_PAIRS = 5;

export const foundKey = (truthId, code) => `found-${truthId}-${code}`;
export const adjudicationKey = (code, id) => `adj-${code}-${id}`;
export const reportKey = (a, b) => `report-${a}-${b}`;

/**
 * Report pairs: rounds (run number, team_2 -> 2) are visited in turn; in each, a seeded pair of runs whose
 * overall report scores differ and which was not drawn before. Side A / B is seeded; the judge's answer is the
 * side with the higher overall score. reports: report/judged.json; key: key.json (codes -> runs).
 */
export function reportPairs(reports, key, seed, n = REPORT_PAIRS) {
  if (!reports?.runs) return [];
  const rounds = {};
  for (const [run, r] of Object.entries(reports.runs)) (rounds[run.match(/_(\d+)$/)?.[1] ?? '0'] ??= []).push({ run, ...r });
  const candidates = Object.fromEntries(Object.entries(rounds).map(([round, rs]) => {
    const sorted = rs.sort((x, y) => x.code.localeCompare(y.code));
    const pairs = [];
    for (let i = 0; i < sorted.length; i++) for (let j = i + 1; j < sorted.length; j++) if (sorted[i].overall !== sorted[j].overall) pairs.push([sorted[i], sorted[j]]);
    return [round, seededShuffle(pairs, `${seed}:report:${round}`)];
  }));
  const order = Object.keys(candidates).sort();
  const out = [];
  for (let k = 0; out.length < n && order.some((r) => candidates[r].length); k++) {
    const round = order[k % order.length];
    const pair = candidates[round].shift();
    if (!pair) continue;
    const [a, b] = seededShuffle(pair, `${seed}:side:${pair[0].code}:${pair[1].code}`);
    out.push({ key: reportKey(a.code, b.code), type: 'report', code: `${a.code}+${b.code}`, codes: [a.code, b.code], overall: [a.overall, b.overall], decision: a.overall > b.overall ? 'A' : 'B', why: 'report pair' });
  }
  return out;
}

/** Every found-packet decision of the judgments as { truthId, code, kind, decision, findings, reason }. */
export function foundDecisions(judgments) {
  const out = [];
  for (const run of Object.values(judgments.runs)) {
    for (const [truthId, e] of Object.entries(run.items)) {
      const decision = e.kind === 'decoy' ? e.fellForDecoy : e.found;
      out.push({ truthId, code: run.code, kind: e.kind, decision: Boolean(decision), findings: e.findings ?? [], reason: e.reason ?? '' });
    }
  }
  return out.sort((a, b) => a.truthId.localeCompare(b.truthId) || a.code.localeCompare(b.code));
}

/** Every adjudication verdict as { code, id, verdict, duplicateOf, reason }. */
export function adjudicationDecisions(judgments) {
  const out = [];
  for (const run of Object.values(judgments.runs)) {
    for (const f of run.adjudication.findings) {
      out.push({ code: run.code, id: f.id, verdict: f.verdict, duplicateOf: f.duplicateOf ?? null, reason: f.reason ?? '' });
    }
  }
  return out.sort((a, b) => a.code.localeCompare(b.code) || byFindingId(a.id, b.id));
}

/**
 * Pure sampling. Found: n = ceil(10 % of the decisions), ceil(n/2) true and the rest false; a stratum
 * that is too small is topped up from the other one. Adjudication: all disputed plus up to
 * `randomAdjudications` of the other verdicts. Same judgments and seed give the same sample.
 */
export function buildSample(judgments, seed, { share = FOUND_SHARE, randomAdjudications = RANDOM_ADJUDICATIONS, reports = null, key = null, hasCandidates = null } = {}) {
  // Decisions without any candidate finding are "not found" / "did not fall" by construction (the judge saw
  // nothing to decide): they are agreed automatically and not shown (amendment 2026-11-29).
  const decisions = foundDecisions(judgments).filter((d) => !hasCandidates || hasCandidates(d.truthId, d.code));
  const n = Math.min(decisions.length, Math.ceil(decisions.length * share));
  const yes = seededShuffle(decisions.filter((d) => d.decision), `${seed}:found:true`);
  const no = seededShuffle(decisions.filter((d) => !d.decision), `${seed}:found:false`);
  let wantYes = Math.min(Math.ceil(n / 2), yes.length);
  let wantNo = Math.min(n - wantYes, no.length);
  wantYes = Math.min(n - wantNo, yes.length);
  const found = [
    ...yes.slice(0, wantYes).map((d) => ({ ...d, why: d.kind === 'decoy' ? 'fell for decoy' : 'found' })),
    ...no.slice(0, wantNo).map((d) => ({ ...d, why: d.kind === 'decoy' ? 'did not fall for decoy' : 'not found' })),
  ].map((d) => ({ key: foundKey(d.truthId, d.code), type: 'found', ...d }));

  const adj = adjudicationDecisions(judgments);
  const disputed = adj.filter((a) => a.verdict === 'disputed');
  const rest = seededShuffle(adj.filter((a) => a.verdict !== 'disputed'), `${seed}:adjudication`).slice(0, randomAdjudications);
  const adjudication = [
    ...disputed.map((a) => ({ ...a, why: 'disputed' })),
    ...rest.map((a) => ({ ...a, why: 'random' })),
  ].map((a) => ({ key: adjudicationKey(a.code, a.id), type: 'adjudication', ...a }));

  // One shuffled order, so the page does not group by kind or by run.
  const report = reportPairs(reports, key, seed);
  return seededShuffle([...found, ...adjudication, ...report].sort((a, b) => a.key.localeCompare(b.key)), `${seed}:order`);
}

if (isMain(import.meta.url)) {
  const set = reviewSet();
  const dir = reviewDir(set);
  const judgments = readJson(join(dir, 'judgments.json'));
  const key = readJson(join(dir, 'key.json'));
  if (!judgments || !key) {
    console.error(`ERROR: need ${join(dir, 'judgments.json')} and ${join(dir, 'key.json')} (run collect.mjs first)`);
    process.exit(1);
  }
  const reports = readJson(join(dir, 'report', 'judged.json'));
  if (!reports) console.error(`WARNING: no ${join(dir, 'report', 'judged.json')}; the sample has no report pairs`);
  const manifest = readJson(join(dir, 'found', 'manifest.json'));
  if (!manifest) {
    console.error(`ERROR: need ${join(dir, 'found', 'manifest.json')}`);
    process.exit(1);
  }
  const hasCandidates = (truthId, code) => Object.keys(manifest.items?.[truthId]?.alias?.[code] ?? {}).length > 0;
  const all = foundDecisions(judgments);
  const auto = all.filter((d) => !hasCandidates(d.truthId, d.code));
  if (auto.some((d) => d.decision)) throw new Error('a positive decision without candidate findings');
  console.log(`decisions without candidate findings (agreed automatically, not shown): ${auto.length} of ${all.length}`);
  const sample = buildSample(judgments, `human:${set}:${key.seed}`, { reports, key, hasCandidates });
  mkdirSync(join(dir, 'human'), { recursive: true });
  writeFileSync(join(dir, 'human', 'sample.json'), JSON.stringify(sample, null, 2) + '\n');
  const count = (type, pred = () => true) => sample.filter((s) => s.type === type && pred(s)).length;
  console.log(
    `sample: ${sample.length} cards in ${join(dir, 'human', 'sample.json')}\n` +
      `  found decisions ${count('found')} (positive ${count('found', (s) => s.decision)}, negative ${count('found', (s) => !s.decision)})\n` +
      `  adjudication ${count('adjudication')} (disputed ${count('adjudication', (s) => s.why === 'disputed')}, random ${count('adjudication', (s) => s.why === 'random')})\n` +
      `  report pairs ${count('report')}`,
  );
}
