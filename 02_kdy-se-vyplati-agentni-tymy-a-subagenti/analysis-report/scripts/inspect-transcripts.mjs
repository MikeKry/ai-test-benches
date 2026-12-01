#!/usr/bin/env node
// Usage: node scripts/inspect-transcripts.mjs <run-dir> [workspace-path]
// Uses session_id from <run-dir>/session.json, else session_id from metrics.env. Writes leaks.json (tool calls that touch the testbench,
// the ground truth, authoring files, snapshots or another run's workspace), outside.json (absolute paths
// outside the run's own workspace, informational), skills-used.json, copies the transcripts to
// <run-dir>/transcripts/ and upserts transcripts, transcript_files, leak, outside_paths, subagent_spawns
// and skills_loaded in metrics.env. Without transcripts the leak check cannot run: leak=unknown (fail closed).
import { cpSync, mkdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fail, readKeyValues, setKeyValues } from './lib/common.mjs';
import { readSession, resolveSessionId } from './lib/session.mjs';
import { scanToolUses, sessionFiles, toolUses } from './lib/transcripts.mjs';

const [out, workspace] = process.argv.slice(2);
if (!out) fail('usage: inspect-transcripts.mjs <run-dir> [workspace-path]', 2);
const metrics = join(out, 'metrics.env');
const sessionId = resolveSessionId(readSession(join(out, 'session.json')), readKeyValues(metrics));
const files = sessionId ? sessionFiles(sessionId) : [];
if (files.length === 0) {
  setKeyValues(metrics, { transcripts: 'missing', transcript_files: 0, leak: 'unknown' });
  console.log('transcripts: missing, leak: unknown');
  process.exit(0);
}

const uses = [];
mkdirSync(join(out, 'transcripts'), { recursive: true });
files.forEach((f, i) => {
  cpSync(f, join(out, 'transcripts', `${String(i).padStart(2, '0')}-${basename(f)}`));
  for (const u of toolUses(f)) uses.push({ ...u, transcript: basename(f) });
});
const { leaks, outside, skills, skillsLoaded, subagentSpawns } = scanToolUses(uses, workspace);
writeFileSync(join(out, 'leaks.json'), JSON.stringify(leaks, null, 2));
writeFileSync(join(out, 'outside.json'), JSON.stringify(outside, null, 2));
writeFileSync(join(out, 'skills-used.json'), JSON.stringify(skills, null, 2));
setKeyValues(metrics, {
  transcripts: files.length,
  transcript_files: files.length,
  leak: leaks.length,
  outside_paths: outside.length,
  subagent_spawns: subagentSpawns,
  skills_loaded: skillsLoaded.join(','),
});
console.log(`transcripts: ${files.length}, leaks: ${leaks.length}, outside paths: ${outside.length}, subagent spawns: ${subagentSpawns}, skills: ${skillsLoaded.join(',') || 'none'}`);
