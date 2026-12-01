// Checks the init event of a probe session (claude -p --output-format stream-json --verbose):
// the mode must see exactly its own specialist files and nothing from the user's Claude setup.
const names = (xs) => (Array.isArray(xs) ? xs : []).map((x) => (typeof x === 'string' ? x : x?.name)).filter(Boolean);

export function checkInit(mode, init) {
  const problems = [];
  for (const key of ['tools', 'skills', 'agents']) {
    if (!Array.isArray(init[key])) problems.push(`init.${key} is not an array`);
  }
  const mcp = names(init.mcp_servers);
  if (mcp.length) problems.push(`MCP servers: ${mcp.join(', ')}`);
  // The CLI ships built-in plugins (path "builtin"); only plugins from the user's setup count.
  const plugins = names((Array.isArray(init.plugins) ? init.plugins : []).filter((p) => p?.path !== 'builtin'));
  if (plugins.length) problems.push(`plugins: ${plugins.join(', ')}`);
  const namespaced = [...names(init.skills), ...names(init.agents), ...names(init.slash_commands)].filter((n) => n.includes(':'));
  if (namespaced.length) problems.push(`plugin names: ${[...new Set(namespaced)].join(', ')}`);

  const skills = names(init.skills).filter((n) => /^oc-[a-z]+$/.test(n));
  const agents = names(init.agents).filter((n) => /^oc-[a-z]+-reviewer$/.test(n));
  const wantSkills = mode === 'skills' ? 5 : 0;
  const wantAgents = mode === 'subagents' || mode === 'team' ? 5 : 0;
  if (skills.length !== wantSkills) problems.push(`expected ${wantSkills} oc-* skills, got ${skills.length}`);
  if (agents.length !== wantAgents) problems.push(`expected ${wantAgents} oc-*-reviewer agents, got ${agents.length}`);

  const tools = Array.isArray(init.tools) ? init.tools : [];
  const delegation = tools.filter((t) => t === 'Agent' || t === 'Task');
  if (wantAgents === 0 && delegation.length) problems.push(`delegation tool available: ${delegation.join(', ')}`);
  if (wantAgents > 0 && !tools.includes('Agent') && !tools.includes('Task')) problems.push('Agent tool missing');
  return problems;
}

/**
 * The mode's skills, agents and slash commands (minus the oc-* files the mode adds) must equal the
 * baseline probe's, so the specialist files are the only difference between modes. Skills mode
 * disables the CLI's bundled skills, so its skills and slash commands only need to be a subset.
 */
export function compareWithBaseline(mode, init, baselineInit) {
  const problems = [];
  for (const key of ['skills', 'agents', 'slash_commands']) {
    const subsetOnly = mode === 'skills' && key !== 'agents';
    const strip = (i) => new Set(names(i[key]).filter((n) => !n.startsWith('oc-')));
    const mine = strip(init);
    const base = strip(baselineInit);
    const extra = [...mine].filter((n) => !base.has(n));
    const missing = [...base].filter((n) => !mine.has(n));
    if (extra.length) problems.push(`${key} not in baseline: ${extra.join(', ')}`);
    if (missing.length && !subsetOnly) problems.push(`${key} missing vs baseline: ${missing.join(', ')}`);
  }
  return problems;
}
