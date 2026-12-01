#!/usr/bin/env node
// Prints the prompt of a run. Usage: node scripts/render-prompt.mjs <mode> <set>
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, fail, readJson } from './lib/common.mjs';
import { PREAMBLE, renderPrompt } from './lib/prompt.mjs';

const [mode, set] = process.argv.slice(2);
if (!PREAMBLE[mode] || !set) fail('usage: node scripts/render-prompt.mjs <mode> <set>', 2);
const modules = readJson(join(ROOT, 'sets', `${set}.json`))?.modules;
if (!Array.isArray(modules)) fail(`sets/${set}.json has no modules`);
const read = (name) => readFileSync(join(ROOT, 'prompts', name), 'utf8');
process.stdout.write(renderPrompt(read(`mode-${PREAMBLE[mode]}.md`), read('task.md'), read('findings-format.md'), modules));
