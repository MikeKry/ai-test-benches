#!/usr/bin/env node
// Calibration recall. Usage: node scripts/recall.mjs <set> <judgments.csv>
// CSV columns: run,truth_id,found(1|0),finding_id,note — one row per run and truth item.
// The CSV is validated first; any problem aborts with exit 1 so recall is never silently miscounted.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT, fail, readJson } from './lib/common.mjs';

export const HEADER = 'run,truth_id,found,finding_id,note';

const stripBom = (text) => text.replace(/^﻿/, '');

export function parseHeader(text) {
  return stripBom(text).split(/\r?\n/)[0].trim();
}

export function parseJudgments(text) {
  return stripBom(text).split(/\r?\n/).slice(1).filter((l) => l.trim()).map((l, i) => {
    const [run, truthId, found, findingId, ...note] = l.split(',');
    return {
      line: i + 2,
      run: run.trim(),
      truthId: (truthId ?? '').trim().replace(/^"(.*)"$/, '$1').trim(),
      foundRaw: (found ?? '').trim(),
      found: (found ?? '').trim() === '1',
      findingId,
      note: note.join(','),
    };
  });
}

/** Returns a list of problems (empty when the judgments are usable). */
export function validateJudgments(rows, truth, header = HEADER) {
  const problems = [];
  if (header !== HEADER) problems.push(`header must be exactly "${HEADER}", got "${header}"`);
  const ids = new Set(truth.map((t) => t.id));
  const seen = new Set();
  const byRun = new Map();
  for (const r of rows) {
    if (r.foundRaw !== '0' && r.foundRaw !== '1') problems.push(`line ${r.line}: found must be 0 or 1, got "${r.foundRaw}"`);
    if (!ids.has(r.truthId)) problems.push(`line ${r.line}: unknown truth_id "${r.truthId}"`);
    const key = `${r.run}\u0000${r.truthId}`;
    if (seen.has(key)) problems.push(`line ${r.line}: duplicate row for run ${r.run} and truth_id ${r.truthId}`);
    seen.add(key);
    if (!byRun.has(r.run)) byRun.set(r.run, new Set());
    byRun.get(r.run).add(r.truthId);
  }
  if (rows.length === 0) problems.push('no judgment rows');
  for (const [run, have] of byRun) {
    const missing = truth.map((t) => t.id).filter((id) => !have.has(id));
    if (missing.length) problems.push(`run ${run}: missing rows for ${missing.join(', ')}`);
  }
  return problems;
}

export function recallByRun(rows, truth) {
  const kind = Object.fromEntries(truth.map((t) => [t.id, t.kind]));
  const seededTotal = truth.filter((t) => t.kind === 'seeded').length;
  const result = {};
  for (const r of rows) {
    result[r.run] ??= { seededFound: 0, seededTotal, recall: 0, decoyHits: 0 };
    if (r.found && kind[r.truthId] === 'seeded') result[r.run].seededFound++;
    if (r.found && kind[r.truthId] === 'decoy') result[r.run].decoyHits++;
  }
  for (const v of Object.values(result)) v.recall = seededTotal ? v.seededFound / seededTotal : 0;
  return result;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [set, csvPath] = process.argv.slice(2);
  const truth = readJson(join(ROOT, 'groundtruth', set ?? '', 'bugs.json'));
  if (!truth || !csvPath) fail('usage: recall.mjs <set> <judgments.csv>', 2);
  const text = readFileSync(csvPath, 'utf8');
  const rows = parseJudgments(text);
  const problems = validateJudgments(rows, truth, parseHeader(text));
  if (problems.length) {
    console.error(`ERROR: ${csvPath} is not a valid judgments file:`);
    for (const p of problems) console.error(`  - ${p}`);
    process.exit(1);
  }
  for (const [run, v] of Object.entries(recallByRun(rows, truth))) {
    console.log(`${run}: recall ${v.seededFound}/${v.seededTotal} = ${(v.recall * 100).toFixed(0)} %, decoy hits ${v.decoyHits}`);
  }
}
