// The run prompt: mode preamble + task with modules, areas and output format filled in.
import { AREA_META } from './areas.mjs';

/** Which prompts/mode-<name>.md each mode uses. */
export const PREAMBLE = { baseline: 'single', mega: 'single', skills: 'single', subagents: 'subagents', team: 'team' };

export function renderPrompt(preamble, task, findingsFormat, modules) {
  const body = task
    .replace('{{MODULES}}', () => modules.map((m) => `- \`src/OrchardCore.Modules/${m}\``).join('\n'))
    .replace('{{AREAS}}', () => Object.values(AREA_META).map((a) => `- **${a.title}**: ${a.summary}`).join('\n'))
    .replace('{{FINDINGS_FORMAT}}', () => findingsFormat.trim());
  const left = body.match(/\{\{[A-Z_]+\}\}/);
  if (left) throw new Error(`unfilled placeholder ${left[0]}`);
  return `${preamble.trim()}\n\n${body.trim()}\n`;
}
