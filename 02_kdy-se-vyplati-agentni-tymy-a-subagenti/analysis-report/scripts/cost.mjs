#!/usr/bin/env node
// Usage: node scripts/cost.mjs <run-dir>...   prints time, cost and tokens per run
import { join } from 'node:path';
import { readKeyValues } from './lib/common.mjs';
import { readSession, readTokens } from './lib/session.mjs';

for (const dir of process.argv.slice(2)) {
  const s = readSession(join(dir, 'session.json'));
  const t = readTokens(s) ?? { input: 0, output: 0, cacheCreate: 0, cacheRead: 0 };
  const m = readKeyValues(join(dir, 'metrics.env'));
  const k = (n) => `${Math.round(n / 1000)}k`;
  console.log(`${dir}: ${m.duration_s ?? '?'} s, $${(s.total_cost_usd ?? 0).toFixed(2)}, turns ${s.num_turns ?? '?'}, ` +
    `in ${k(t.input)} cache-write ${k(t.cacheCreate)} cache-read ${k(t.cacheRead)} out ${k(t.output)}`);
}
