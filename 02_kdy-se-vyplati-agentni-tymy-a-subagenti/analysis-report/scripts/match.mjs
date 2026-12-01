#!/usr/bin/env node
// Usage: node scripts/match.mjs <run-dir> <set> [window=10]
// Writes <run-dir>/candidates.json: for every ground truth item the findings near it, plus unmatched findings.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fail, readJson } from './lib/common.mjs';
import { loadTruth } from './lib/truthset.mjs';
import { matchCandidates } from './lib/match.mjs';

const [out, set, windowArg] = process.argv.slice(2);
const findings = readJson(join(out ?? '', 'findings.normalized.json'));
let truth = null;
try {
  truth = loadTruth(set ?? '');
} catch (e) {
  if (!/^no groundtruth\//.test(e.message)) fail(e.message, 2);
}
if (!findings || !truth) fail('usage: match.mjs <run-dir> <set> [window]; needs findings.normalized.json and bugs.json', 2);
const result = matchCandidates(findings, truth, Number(windowArg ?? 10));
writeFileSync(join(out, 'candidates.json'), JSON.stringify(result, null, 2));
const hit = Object.values(result.byTruth).filter((c) => c.length > 0).length;
console.log(`${hit}/${truth.length} truth items have candidates; ${result.unmatched.length} findings unmatched`);
