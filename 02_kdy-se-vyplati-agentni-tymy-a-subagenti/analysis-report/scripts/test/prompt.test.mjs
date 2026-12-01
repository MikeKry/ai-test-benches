import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PREAMBLE, renderPrompt } from '../lib/prompt.mjs';

test('fills modules, areas and findings format, preamble first', () => {
  const out = renderPrompt('Work alone.', 'Mods:\n{{MODULES}}\nAreas:\n{{AREAS}}\nFmt:\n{{FINDINGS_FORMAT}}', 'FORMAT', ['OrchardCore.Lists']);
  assert.ok(out.startsWith('Work alone.\n\n'));
  assert.match(out, /- `src\/OrchardCore\.Modules\/OrchardCore\.Lists`/);
  assert.match(out, /- \*\*Security\*\*: input handling/);
  assert.match(out, /Fmt:\nFORMAT/);
  assert.doesNotMatch(out, /\{\{/);
});

test('the three single-session modes share one preamble', () => {
  assert.equal(PREAMBLE.baseline, 'single');
  assert.equal(PREAMBLE.mega, 'single');
  assert.equal(PREAMBLE.skills, 'single');
  assert.equal(PREAMBLE.subagents, 'subagents');
  assert.equal(PREAMBLE.team, 'team');
});

test('fails on an unknown placeholder', () => {
  assert.throws(() => renderPrompt('', '{{NOPE}}', '', []), /unfilled placeholder/);
});
