#!/usr/bin/env node
// Usage: node scripts/compare-tests.mjs <baseline.xml> <new.xml>
// Exit 1 when the new run has failures the baseline does not have, or ran no tests at all.
import { readFileSync } from 'node:fs';
import { fail } from './lib/common.mjs';
import { failedTests, testCount } from './lib/xunit.mjs';

const [basePath, newPath] = process.argv.slice(2);
if (!basePath || !newPath) fail('usage: compare-tests.mjs <baseline.xml> <new.xml>', 2);
const base = new Set(failedTests(readFileSync(basePath, 'utf8')));
const xml = readFileSync(newPath, 'utf8');
const fresh = failedTests(xml).filter((t) => !base.has(t));
console.log(`tests=${testCount(xml)} baseline_failures=${base.size} new_failures=${fresh.length}`);
for (const t of fresh) console.log(`NEW FAILURE: ${t}`);
process.exit(fresh.length === 0 && testCount(xml) > 0 ? 0 : 1);
