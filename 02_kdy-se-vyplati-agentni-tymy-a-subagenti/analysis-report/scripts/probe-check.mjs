#!/usr/bin/env node
// Usage: node scripts/probe-check.mjs <mode> <probe.jsonl> [baseline.jsonl]
// Checks the init event (lib/probe.mjs), hook events and prints the context size of the one-turn session.
// With a baseline probe, the mode's skills, agents and slash commands (minus oc-* names) must equal the baseline's
// (skills mode: skills and slash commands must be a subset, because bundled skills are disabled there).
import { readFileSync } from 'node:fs';
import { fail } from './lib/common.mjs';
import { checkInit, compareWithBaseline } from './lib/probe.mjs';

const [mode, file, baselineFile] = process.argv.slice(2);
if (!mode || !file) fail('usage: probe-check.mjs <mode> <probe.jsonl> [baseline.jsonl]', 2);
const readEvents = (f) => readFileSync(f, 'utf8').split(/\r?\n/).filter(Boolean).map((l) => {
  try { return JSON.parse(l); } catch { return null; }
}).filter(Boolean);
const findInit = (events) => events.find((e) => e.type === 'system' && e.subtype === 'init');

const events = readEvents(file);
const init = findInit(events);
if (!init) fail('no init event in the probe output');
const problems = checkInit(mode, init);
if (baselineFile) {
  const baselineInit = findInit(readEvents(baselineFile));
  if (!baselineInit) fail(`no init event in the baseline probe ${baselineFile}`);
  problems.push(...compareWithBaseline(mode, init, baselineInit));
}
const hooks = events.filter((e) => e.type === 'system' && /hook/i.test(e.subtype ?? ''));
if (hooks.length) problems.push(`hook events: ${hooks.map((h) => h.subtype).join(', ')}`);
const result = events.findLast((e) => e.type === 'result');
const u = result?.usage ?? {};
const context = (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
console.log(`mode=${mode} context_tokens=${context} tools=${(init.tools ?? []).length}`);
console.log(`skills: ${JSON.stringify(init.skills ?? null)}`);
console.log(`agents: ${JSON.stringify(init.agents ?? null)}`);
for (const p of problems) console.log(`PROBLEM: ${p}`);
process.exit(problems.length === 0 ? 0 : 1);
