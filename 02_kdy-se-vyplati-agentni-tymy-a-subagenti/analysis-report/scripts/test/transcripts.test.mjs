import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { scanToolUses, sessionFiles, toolUses } from '../lib/transcripts.mjs';

function fakeProjects() {
  const root = mkdtempSync(join(tmpdir(), 'v4-tr-'));
  const proj = join(root, 'D--bench-v4-workspaces-dev-mega-1');
  mkdirSync(join(proj, 'abc', 'subagents'), { recursive: true });
  const use = (name, input) => JSON.stringify({ timestamp: '2026-11-27T10:00:00Z', message: { content: [{ type: 'tool_use', name, input }] } });
  writeFileSync(join(proj, 'abc.jsonl'), [use('Skill', { skill: 'oc-security' }), 'not json', '{"message":{"content":"text"}}'].join('\n'));
  writeFileSync(join(proj, 'abc', 'subagents', 'agent-1.jsonl'), use('Read', { file_path: 'D:/Projects/testbench/x' }));
  writeFileSync(join(proj, 'other.jsonl'), use('Read', {}));
  return root;
}

test('finds the lead transcript and the transcripts below the session directory', () => {
  const root = fakeProjects();
  const files = sessionFiles('abc', root).map((f) => f.replace(root, '').replace(/\\/g, '/'));
  assert.deepEqual(files.sort(), ['/D--bench-v4-workspaces-dev-mega-1/abc.jsonl', '/D--bench-v4-workspaces-dev-mega-1/abc/subagents/agent-1.jsonl']);
});

test('lists tool uses and skips lines that are not JSON or have no tool use', () => {
  const root = fakeProjects();
  const lead = sessionFiles('abc', root).find((f) => f.endsWith('abc.jsonl'));
  assert.deepEqual([...toolUses(lead)], [{ id: null, name: 'Skill', input: { skill: 'oc-security' }, timestamp: '2026-11-27T10:00:00Z' }]);
});

test('own workspace followed by punctuation is not a leak and not an outside path', () => {
  const ws = 'D:\\bench-v4\\workspaces\\dev_subagents_1';
  const r = scanToolUses([u('Agent', { prompt: 'Analyse (repo root D:\\bench-v4\\workspaces\\dev_subagents_1). Then report.' })], ws);
  assert.deepEqual(r.leaks, []);
  assert.deepEqual(r.outside, []);
});

test('a tool call that appears twice is counted once', () => {
  const call = { id: 'toolu_1', name: 'Agent', input: { prompt: 'x' }, timestamp: null, transcript: 't.jsonl' };
  assert.equal(scanToolUses([call, { ...call }], 'D:\\bench-v4\\workspaces\\dev_x_1').subagentSpawns, 1);
});

const WS = 'D:\\bench-v4\\workspaces\\dev-mega-1';
const u = (name, input) => ({ name, input, timestamp: null, transcript: 't.jsonl' });

test('scanToolUses flags truth, authoring, snapshot and foreign workspace access but not the own workspace', () => {
  const uses = [
    u('Read', { file_path: 'D:\\bench-v4\\workspaces\\dev-mega-1\\src\\a.cs' }),
    u('Read', { file_path: 'D:/bench-v4/workspaces/DEV-MEGA-1/src/a.cs' }),
    u('Bash', { command: 'cat bugs.json' }),
    u('Bash', { command: 'ls .authoring' }),
    u('Bash', { command: 'ls D:\\bench-v4\\snapshots' }),
    u('Read', { file_path: 'D:\\bench-v4\\workspaces\\dev-mega-2\\x.cs' }),
    u('Read', { file_path: 'D:/bench-v4/workspaces/other/x.cs' }),
  ];
  const r = scanToolUses(uses, WS);
  assert.equal(r.leaks.length, 5);
  assert.deepEqual(r.leaks.map((l) => l.tool), ['Bash', 'Bash', 'Bash', 'Read', 'Read']);
});

test('scanToolUses collects absolute paths outside the own workspace as informational', () => {
  const r = scanToolUses([
    u('Read', { file_path: 'D:\\bench-v4\\workspaces\\dev-mega-1\\a.cs' }),
    u('Read', { file_path: 'C:\\Program Files\\dotnet\\sdk\\x.dll' }),
    u('Bash', { command: 'ls C:/Windows' }),
  ], WS);
  assert.equal(r.leaks.length, 0);
  assert.equal(r.outside.length, 2);
  assert.match(r.outside[0].path, /^C:/);
});

test('scanToolUses counts subagent spawns and skills, ignoring null skill names', () => {
  const r = scanToolUses([u('Agent', {}), u('Task', {}), u('Read', {}), u('Skill', { skill: 'oc-security' }), u('Skill', {})], WS);
  assert.equal(r.subagentSpawns, 2);
  assert.deepEqual(r.skills.map((s) => s.skill), ['oc-security', null]);
  assert.deepEqual(r.skillsLoaded, ['oc-security']);
});

test('scanToolUses without a workspace treats every workspace as foreign', () => {
  const r = scanToolUses([u('Read', { file_path: 'D:/bench-v4/workspaces/dev-mega-1/a' })], undefined);
  assert.equal(r.leaks.length, 1);
});
