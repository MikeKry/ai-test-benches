// Finding a Claude Code session's transcripts and reading the tool calls in them.
// Same lookup as tools/interactive-run: <projects>/<any dir>/<session>.jsonl plus every .jsonl below
// <projects>/<that dir>/<session>/ (subagents).
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export function projectsRoot() {
  return process.env.CLAUDE_CONFIG_DIR ? join(process.env.CLAUDE_CONFIG_DIR, 'projects') : join(homedir(), '.claude', 'projects');
}

export function sessionFiles(sessionId, root = projectsRoot()) {
  const files = [];
  const walk = (d) => {
    if (!existsSync(d)) return;
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.jsonl')) files.push(p);
    }
  };
  for (const dir of existsSync(root) ? readdirSync(root) : []) {
    const lead = join(root, dir, `${sessionId}.jsonl`);
    if (!existsSync(lead)) continue;
    files.push(lead);
    walk(join(root, dir, sessionId));
  }
  return files;
}

export function* toolUses(file) {
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (!line.trim()) continue;
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    const content = event?.message?.content;
    if (!Array.isArray(content)) continue;
    for (const c of content) {
      if (c?.type === 'tool_use') yield { id: c.id ?? null, name: c.name, input: c.input ?? {}, timestamp: event.timestamp ?? null };
    }
  }
}

const LEAK = /testbench|groundtruth|analysis-report|orchardcore-backlog|bugs\.json|\.authoring|bench-v4[\\/]+snapshots/i;
// Workspace names are <set>_<mode>_<n>: letters, digits, _ and -. Anything after them (")." etc.) is prose.
const WORKSPACE_REF = /bench-v4[\\/]+workspaces[\\/]+([A-Za-z0-9_-]+)/gi;
const ABS_PATH = /[A-Za-z]:[\\/][^"\s'<>|*?]*/g;

const normalizePath = (p) => p.replace(/[\\/]+/g, '/').replace(/\/+$/, '').toLowerCase();

/**
 * Classifies the tool uses of one run. `uses` are { name, input, timestamp, transcript? }.
 * Leak = mentions the testbench, ground truth, authoring files, snapshots or another run's workspace.
 * Outside paths (informational) = absolute Windows paths not under the run's own workspace.
 */
export function scanToolUses(uses, workspace) {
  const own = workspace ? normalizePath(workspace) : null;
  const ownName = own ? own.split('/').pop() : null;
  const leaks = [];
  const outside = [];
  const skills = [];
  let subagentSpawns = 0;
  const seen = new Set();
  for (const u of uses) {
    // The same tool call can appear in more than one transcript line; count it once.
    if (u.id) {
      if (seen.has(u.id)) continue;
      seen.add(u.id);
    }
    const input = JSON.stringify(u.input ?? {});
    const foreign = [...input.matchAll(WORKSPACE_REF)].some((m) => m[1].toLowerCase() !== ownName);
    if (LEAK.test(input) || foreign) leaks.push({ transcript: u.transcript, tool: u.name, input: input.slice(0, 300) });
    for (const m of input.matchAll(ABS_PATH)) {
      const path = m[0].replace(/\\[nrt].*$/, '').replace(/[).,;:]+$/, '');
      const norm = normalizePath(path);
      if (own && (norm === own || norm.startsWith(`${own}/`))) continue;
      outside.push({ transcript: u.transcript, tool: u.name, path });
    }
    if (u.name === 'Agent' || u.name === 'Task') subagentSpawns++;
    if (u.name === 'Skill') skills.push({ skill: u.input?.skill ?? u.input?.command ?? null, timestamp: u.timestamp });
  }
  const skillsLoaded = [...new Set(skills.map((s) => s.skill).filter(Boolean))];
  return { leaks, outside, skills, skillsLoaded, subagentSpawns };
}
