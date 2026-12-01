#!/usr/bin/env node
// Writes modes/ from refs/<area>.md and prompts/findings-format.md, and reports each ref's size.
// Usage: node scripts/build-modes.mjs
// Size is estimated as characters / 3.1, the ratio measured by the mega probe (2026-11-28: 280,317
// characters of CLAUDE.md = 90,504 tokens). Target 15k to 20k tokens per ref (spec amended: ~18k).
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { ROOT, fail } from './lib/common.mjs';
import { AREAS } from './lib/areas.mjs';
import { renderModes } from './lib/render-modes.mjs';

const refs = {};
for (const a of AREAS) {
  try {
    refs[a] = readFileSync(join(ROOT, 'refs', `${a}.md`), 'utf8');
  } catch {
    fail(`missing refs/${a}.md`);
  }
}
const files = renderModes(refs, readFileSync(join(ROOT, 'prompts', 'findings-format.md'), 'utf8'));
rmSync(join(ROOT, 'modes'), { recursive: true, force: true });
for (const [path, text] of Object.entries(files)) {
  const target = join(ROOT, 'modes', path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, text);
}
let outOfRange = 0;
for (const a of AREAS) {
  const tokens = Math.round(refs[a].length / 3.1);
  const ok = tokens >= 15000 && tokens <= 20000;
  if (!ok) outOfRange++;
  console.log(`${a.padEnd(12)} ~${tokens} tokens ${ok ? '' : '(outside 15k-20k)'}`);
}
console.log(`wrote ${Object.keys(files).length} files to modes/`);
process.exit(outOfRange > 0 ? 1 : 0);
