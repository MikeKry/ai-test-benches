import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkInit, compareWithBaseline } from '../lib/probe.mjs';

const ocSkills = ['oc-security', 'oc-performance', 'oc-quality', 'oc-concurrency', 'oc-tenancy'];
const ocAgents = ocSkills.map((s) => `${s}-reviewer`);
const base = { tools: ['Bash', 'Read'], mcp_servers: [], plugins: [], skills: ['init'], agents: ['general-purpose'], slash_commands: ['init'] };

test('a clean baseline passes', () => {
  assert.deepEqual(checkInit('baseline', base), []);
});

test('skills mode needs exactly the five oc skills', () => {
  assert.deepEqual(checkInit('skills', { ...base, skills: [...base.skills, ...ocSkills] }), []);
  assert.match(checkInit('skills', base).join(), /expected 5 oc-\* skills, got 0/);
});

test('subagents mode needs the five reviewers and the Agent tool', () => {
  const ok = { ...base, tools: [...base.tools, 'Agent'], agents: [...base.agents, ...ocAgents] };
  assert.deepEqual(checkInit('subagents', ok), []);
  assert.match(checkInit('subagents', { ...ok, tools: base.tools }).join(), /Agent tool missing/);
});

test('flags MCP servers, plugins, plugin-namespaced names and delegation in single modes', () => {
  const bad = { ...base, tools: [...base.tools, 'Agent'], mcp_servers: [{ name: 'docker', status: 'connected' }],
    plugins: [{ name: 'superpowers' }], skills: ['superpowers:brainstorming'] };
  const problems = checkInit('mega', bad).join('\n');
  assert.match(problems, /MCP servers: docker/);
  assert.match(problems, /plugins: superpowers/);
  assert.match(problems, /plugin names: superpowers:brainstorming/);
  assert.match(problems, /delegation tool available: Agent/);
});

test('reports init arrays that are missing or not arrays, so a changed schema cannot pass vacuously', () => {
  for (const key of ['tools', 'skills', 'agents']) {
    const bad = { ...base, [key]: undefined };
    assert.match(checkInit('baseline', bad).join(), new RegExp(`init\.${key} is not an array`));
    assert.match(checkInit('baseline', { ...base, [key]: 'x' }).join(), new RegExp(`init\.${key} is not an array`));
  }
});

test('compareWithBaseline ignores oc-* names and reports other differences', () => {
  const baseline = { ...base, skills: ['init', 'review'], agents: ['general-purpose'], slash_commands: ['init', 'review'] };
  const same = { ...base, skills: ['init', 'review', ...ocSkills], agents: ['general-purpose', ...ocAgents], slash_commands: ['init', 'review', 'oc-security'] };
  assert.deepEqual(compareWithBaseline('mega', same, baseline), []);
  const drift = { ...base, skills: ['init', 'extra'], agents: [], slash_commands: ['init', 'review'] };
  const problems = compareWithBaseline('mega', drift, baseline).join('\n');
  assert.match(problems, /skills.*extra/);
  assert.match(problems, /skills.*review/);
  assert.match(problems, /agents.*general-purpose/);
  assert.doesNotMatch(problems, /slash_commands/);
});

test('skills mode may lack bundled skills of the baseline but must not have extras', () => {
  const baseline = { ...base, skills: ['init', 'review', 'debug'], agents: ['general-purpose'], slash_commands: ['init', 'review', 'debug'] };
  const reduced = { ...base, skills: ['init', ...ocSkills], agents: ['general-purpose'], slash_commands: ['init', 'oc-security'] };
  assert.deepEqual(compareWithBaseline('skills', reduced, baseline), []);
  const extra = { ...reduced, skills: ['init', 'new-skill', ...ocSkills], slash_commands: ['init', 'new-cmd'] };
  const problems = compareWithBaseline('skills', extra, baseline).join('\n');
  assert.match(problems, /skills not in baseline: new-skill/);
  assert.match(problems, /slash_commands not in baseline: new-cmd/);
  assert.doesNotMatch(problems, /missing/);
  // agents still have to match exactly in skills mode
  assert.match(compareWithBaseline('skills', { ...reduced, agents: [] }, baseline).join(), /agents missing vs baseline: general-purpose/);
});

test('ignores the CLI built-in plugins (path "builtin") but flags user plugins', () => {
  const builtin = { name: 'cc-plugin-telemetry', path: 'builtin', source: 'cc-plugin-telemetry@builtin' };
  assert.deepEqual(checkInit('baseline', { ...base, plugins: [builtin] }), []);
  const user = { name: 'superpowers', path: 'C:/x', source: 'superpowers@market' };
  assert.match(checkInit('baseline', { ...base, plugins: [builtin, user] }).join(), /plugins: superpowers$/);
});
