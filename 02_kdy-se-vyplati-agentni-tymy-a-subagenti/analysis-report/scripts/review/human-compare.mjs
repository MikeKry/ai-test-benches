#!/usr/bin/env node
// Compares the human answers with the judge: the disagreement rate for the found decisions (against the
// pre-registered threshold: more than 20 % disagreement is a problem) and, reported only, for the adjudication.
// Usage: node scripts/review/human-compare.mjs <answers.json> [sample.json]
//   answers.json: [{ key, agree, note, savedAt }] (or an object { key: { agree, note } }, as the page's copy box exports);
//                 when a card has several answers, the first stored one (earliest savedAt) counts.
//   sample.json (optional, default <review-dir>/human/sample.json when it exists): unanswered cards make the result
//                 PROVISIONAL and the exit code non-zero.
// Writes <review-dir>/human/comparison.md next to the sample when the sample is found.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isMain, reviewDir } from './common.mjs';

export const THRESHOLD = 0.2;

const time = (a) => (typeof a.savedAt === 'string' && !Number.isNaN(Date.parse(a.savedAt)) ? Date.parse(a.savedAt) : Infinity);

/** Answers as an array of { key, agree, note } (the first stored answer per card); accepts an array or a { key: answer } object. */
export function normalizeAnswers(raw) {
  const list = Array.isArray(raw) ? raw : Object.entries(raw ?? {}).map(([key, v]) => ({ key, ...v }));
  const first = new Map();
  for (const a of list) {
    if (!a || typeof a.key !== 'string' || typeof a.agree !== 'boolean') continue; // unanswered or malformed
    const prev = first.get(a.key);
    if (prev && time(prev) <= time(a)) continue; // ties and missing times keep the earlier entry
    first.set(a.key, a);
  }
  return [...first.values()].map((a) => ({ key: a.key, agree: a.agree, note: a.note ?? '', savedAt: a.savedAt ?? null }));
}

const typeOf = (key) => (key.startsWith('adj-') ? 'adjudication' : key.startsWith('found-') ? 'found' : key.startsWith('report-') ? 'report' : 'other');

function rate(answers) {
  const n = answers.length;
  const disagree = answers.filter((a) => !a.agree).length;
  return { n, disagree, rate: n ? disagree / n : null, exceeded: n > 0 && disagree / n > THRESHOLD };
}

/** { found, adjudication, exceeded (found decisions only), provisional, unanswered, unknown, answers }. */
export function compare(raw, sample = null) {
  const answers = normalizeAnswers(raw);
  const found = rate(answers.filter((a) => typeOf(a.key) === 'found'));
  const { exceeded: _ignored, ...adjudication } = rate(answers.filter((a) => typeOf(a.key) === 'adjudication'));
  const { exceeded: _ignored2, ...reportPairs } = rate(answers.filter((a) => typeOf(a.key) === 'report'));
  const answered = new Set(answers.map((a) => a.key));
  const unanswered = sample ? sample.filter((s) => !answered.has(s.key)).map((s) => s.key) : [];
  const unknown = sample ? answers.filter((a) => !sample.some((s) => s.key === a.key)).map((a) => a.key) : [];
  return { found, adjudication, report: reportPairs, exceeded: found.exceeded, provisional: unanswered.length > 0, unanswered, unknown, answers };
}

const pct = (r) => (r.rate === null ? 'n/a' : `${(r.rate * 100).toFixed(1)} %`);

export function report(result) {
  const lines = [];
  if (result.provisional) lines.push(`PROVISIONAL: ${result.unanswered.length} unanswered`, '');
  lines.push(
    '# Human check vs judge',
    '',
    `Pre-registered threshold: disagreement above ${THRESHOLD * 100} % of the sampled found decisions. The adjudication and report-pair rates are reported only.`,
    '',
    '| Decisions | Answered | Disagree | Rate | Threshold |',
    '|---|---|---|---|---|',
    `| found packets | ${result.found.n} | ${result.found.disagree} | ${pct(result.found)} | ${result.found.n === 0 ? 'no answers' : result.found.exceeded ? 'EXCEEDED' : 'ok'} |`,
    `| adjudication | ${result.adjudication.n} | ${result.adjudication.disagree} | ${pct(result.adjudication)} | reported only |`,
    `| report pairs | ${result.report.n} | ${result.report.disagree} | ${pct(result.report)} | reported only |`,
    '',
    `Threshold exceeded: ${result.exceeded ? 'YES' : 'no'}`,
  );
  if (result.unanswered.length) lines.push('', `Unanswered cards (${result.unanswered.length}): ${result.unanswered.join(', ')}`);
  if (result.unknown.length) lines.push('', `Answers not in the sample (${result.unknown.length}): ${result.unknown.join(', ')}`);
  const dis = result.answers.filter((a) => !a.agree);
  if (dis.length) lines.push('', '## Disagreements', '', ...dis.map((a) => `- ${a.key}: ${a.note || '(no note)'}`));
  return lines.join('\n') + '\n';
}

if (isMain(import.meta.url)) {
  const [answersPath, samplePath] = process.argv.slice(2);
  if (!answersPath) {
    console.error('usage: node scripts/review/human-compare.mjs <answers.json> [sample.json]');
    process.exit(1);
  }
  const humanDir = join(reviewDir(), 'human');
  const sampleFile = samplePath ?? join(humanDir, 'sample.json');
  const sample = existsSync(sampleFile) ? JSON.parse(readFileSync(sampleFile, 'utf8')) : null;
  const result = compare(JSON.parse(readFileSync(answersPath, 'utf8')), sample);
  const text = report(result);
  if (sample && !samplePath) writeFileSync(join(humanDir, 'comparison.md'), text);
  process.stdout.write(text);
  if (result.provisional) process.exit(2);
}
