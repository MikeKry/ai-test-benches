import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AREAS } from '../lib/areas.mjs';
import { renderModes } from '../lib/render-modes.mjs';

const refs = Object.fromEntries(AREAS.map((a) => [a, `REF-${a}-BODY\nsecond line`]));
const files = renderModes(refs, 'FORMAT-TEXT');

test('every ref appears verbatim in mega, skills, subagents and team', () => {
  for (const a of AREAS) {
    assert.ok(files['mega/CLAUDE.md'].includes(refs[a]), `mega ${a}`);
    assert.ok(files[`skills/.claude/skills/oc-${a}/SKILL.md`].includes(refs[a]), `skill ${a}`);
    assert.ok(files[`subagents/.claude/agents/oc-${a}-reviewer.md`].includes(refs[a]), `agent ${a}`);
  }
});

test('subagents and team get identical agent definitions', () => {
  for (const a of AREAS) {
    assert.equal(files[`subagents/.claude/agents/oc-${a}-reviewer.md`], files[`team/.claude/agents/oc-${a}-reviewer.md`]);
  }
});

test('agents carry the findings format and are pinned to sonnet; skills are not', () => {
  const agent = files['subagents/.claude/agents/oc-security-reviewer.md'];
  assert.match(agent, /^---\nname: oc-security-reviewer\n/);
  assert.match(agent, /\nmodel: sonnet\ndisallowedTools: Agent, Task\n---/);
  assert.ok(agent.includes('FORMAT-TEXT'));
  assert.match(files['skills/.claude/skills/oc-security/SKILL.md'], /^---\nname: oc-security\ndescription: Security reference/);
});

test('baseline gets nothing but a placeholder file', () => {
  assert.deepEqual(Object.keys(files).filter((p) => p.startsWith('baseline/')), ['baseline/.gitkeep']);
});

test('a missing ref is an error', () => {
  assert.throws(() => renderModes({ ...refs, tenancy: ' ' }, 'F'), /missing refs: tenancy/);
});
