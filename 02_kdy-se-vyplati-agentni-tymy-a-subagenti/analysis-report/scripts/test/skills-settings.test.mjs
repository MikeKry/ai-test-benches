import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { nonOcSkills, probeSkills, skillsSettings } from '../lib/skills-settings.mjs';

const dir = mkdtempSync(join(tmpdir(), 'skills-settings-'));
const probe = (lines) => {
  const f = join(dir, `p${Math.random().toString(36).slice(2)}.jsonl`);
  writeFileSync(f, lines.join('\n') + '\n');
  return f;
};

test('finds the init event even when it is not the first line', () => {
  const text = [JSON.stringify({ type: 'system', subtype: 'hook_started' }), 'not json',
    JSON.stringify({ type: 'system', subtype: 'init', skills: ['init', 'oc-security'] })].join('\n');
  assert.deepEqual(probeSkills(text), ['init', 'oc-security']);
  assert.equal(probeSkills('{"type":"result"}'), null);
});

test('denies the non-oc skills of the baseline probe plus the residual list', () => {
  const f = probe([JSON.stringify({ type: 'system', subtype: 'hook_started' }),
    JSON.stringify({ type: 'system', subtype: 'init', skills: ['review', 'oc-quality'] })]);
  const warnings = [];
  assert.deepEqual(nonOcSkills(f, (m) => warnings.push(m)), ['design', 'doctor', 'plugin-authoring', 'review']);
  assert.deepEqual(warnings, []);
});

test('warns and keeps the residual list when the probe is missing or unreadable', () => {
  for (const f of [join(dir, 'missing.jsonl'), probe(['garbage']), undefined]) {
    const warnings = [];
    assert.deepEqual(nonOcSkills(f, (m) => warnings.push(m)), ['design', 'doctor', 'plugin-authoring']);
    assert.equal(warnings.length, 1);
  }
});

test('skillsSettings disables bundled skills and appends the denies', () => {
  const out = skillsSettings({ permissions: { deny: ['X'] } }, undefined);
  assert.equal(out.disableBundledSkills, true);
  assert.deepEqual(out.permissions.deny, ['X', 'Skill(design)', 'Skill(doctor)', 'Skill(plugin-authoring)']);
});
