#!/usr/bin/env node
// Runs eligible for scoring and their random codes.
// Usage: REVIEW_SET=<set> node scripts/review/runs.mjs   (creates <review-dir>/key.json once; prints only the count)
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, readJson, readKeyValues } from '../lib/common.mjs';
import { isMain, reviewDir, reviewSet, seededShuffle } from './common.mjs';

/** Run directories of results/<set> whose metrics.env says validity=valid and leak=0. */
export function eligibleRuns(set, resultsRoot = join(ROOT, 'results')) {
  const dir = join(resultsRoot, set);
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .filter((name) => {
      const m = readKeyValues(join(dir, name, 'metrics.env'));
      return m.validity === 'valid' && m.leak === '0';
    })
    .sort();
}

/** { R01: run, R02: run, ... }: the sorted runs shuffled by the seed. */
export function assignCodes(runs, seed) {
  const shuffled = seededShuffle([...runs].sort(), `codes:${seed}`);
  const width = Math.max(2, String(shuffled.length).length);
  return Object.fromEntries(shuffled.map((run, i) => [`R${String(i + 1).padStart(width, '0')}`, run]));
}

/** Reads <dir>/key.json, or creates it with a random seed. An existing key is never regenerated. */
export function loadOrCreateKey(dir, runs, seed = randomBytes(8).toString('hex')) {
  const file = join(dir, 'key.json');
  if (existsSync(file)) {
    const key = readJson(file);
    const have = Object.values(key?.codes ?? {}).sort();
    const want = [...runs].sort();
    if (JSON.stringify(have) !== JSON.stringify(want)) {
      throw new Error(`${file} was made for other runs (${have.join(', ')}) than the eligible ones (${want.join(', ')}); not regenerating it`);
    }
    return key;
  }
  const key = { seed, codes: assignCodes(runs, seed) };
  mkdirSync(dir, { recursive: true });
  writeFileSync(file, JSON.stringify(key, null, 2) + '\n');
  return key;
}

/** [{ code, run, findings }] in code order, findings from results/<set>/<run>/findings.normalized.json. */
export function loadCodedRuns(set, key, resultsRoot = join(ROOT, 'results')) {
  return Object.entries(key.codes)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([code, run]) => {
      const findings = readJson(join(resultsRoot, set, run, 'findings.normalized.json'));
      if (!Array.isArray(findings)) throw new Error(`${code}: no findings.normalized.json`);
      return { code, run, findings };
    });
}

if (isMain(import.meta.url)) {
  const set = reviewSet();
  const runs = eligibleRuns(set);
  if (runs.length === 0) {
    console.error(`ERROR: no eligible runs in results/${set}`);
    process.exit(1);
  }
  const key = loadOrCreateKey(reviewDir(set), runs);
  console.log(`${Object.keys(key.codes).length} eligible runs of set ${set} have codes in ${join(reviewDir(set), 'key.json')}`);
}
