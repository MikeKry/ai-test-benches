#!/usr/bin/env node
// Usage: node scripts/truth-cli.mjs check <set> <snapshot-dir>   validate bugs.json and its anchors
//        node scripts/truth-cli.mjs patches <set>                print patch paths in file order
//        node scripts/truth-cli.mjs check-file <truth.json> <snapshot-dir>   same check for any truth file
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, fail, readJson } from './lib/common.mjs';
import { checkAnchors, validateTruth } from './lib/truth.mjs';

const [cmd, set, snapshot] = process.argv.slice(2);

function report(items, snap) {
  const errors = validateTruth(items);
  if (errors.length === 0) {
    const read = (f) => (existsSync(join(snap, f)) ? readFileSync(join(snap, f), 'utf8') : null);
    errors.push(...checkAnchors(items, read));
  }
  for (const e of errors) console.log(e);
  console.log(errors.length === 0 ? `OK: ${items.length} items` : `${errors.length} problem(s)`);
  process.exit(errors.length === 0 ? 0 : 1);
}

if (cmd === 'check-file') {
  // Prints only ids and problems, never mechanisms (the user runs this on their hidden truth).
  if (!set || !snapshot) fail('usage: truth-cli.mjs check-file <truth.json> <snapshot-dir>', 2);
  const fileItems = readJson(set);
  if (fileItems === null) fail(`cannot read ${set}`, 2);
  report(fileItems, snapshot);
}

const dir = join(ROOT, 'groundtruth', set ?? '');
const items = readJson(join(dir, 'bugs.json'));
if (!set || items === null) fail(`usage: truth-cli.mjs <check|patches|check-file> <set> [snapshot-dir]; no groundtruth/${set}/bugs.json`, 2);

if (cmd === 'patches') {
  const seen = new Set();
  for (const t of items) {
    if (t.patch && !seen.has(t.patch)) {
      seen.add(t.patch);
      console.log(join(dir, t.patch).replace(/\\/g, '/'));
    }
  }
} else if (cmd === 'check') {
  if (!snapshot) fail('check needs the snapshot directory', 2);
  report(items, snapshot);
} else {
  fail(`unknown command '${cmd}'`, 2);
}
