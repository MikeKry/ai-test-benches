// Renders the files each mode puts into a workspace, from the five refs. One source, so the specialist
// text is byte-identical in every mode that carries it. Keys are paths under modes/.
import { AREAS, AREA_META } from './areas.mjs';

export function renderModes(refs, findingsFormat) {
  const missing = AREAS.filter((a) => !refs[a]?.trim());
  if (missing.length > 0) throw new Error(`missing refs: ${missing.join(', ')}`);
  const body = (a) => refs[a].trim();

  const files = { 'baseline/.gitkeep': '' };
  files['mega/CLAUDE.md'] = [
    '# Specialist references',
    '',
    'The five references below describe what to look for in each analysis area.',
    '',
    ...AREAS.map((a) => `# Reference: ${AREA_META[a].title}\n\n${body(a)}\n`),
  ].join('\n');

  for (const a of AREAS) {
    const { title, summary } = AREA_META[a];
    files[`skills/.claude/skills/oc-${a}/SKILL.md`] =
      `---\nname: oc-${a}\ndescription: ${title} reference for analysing OrchardCore and .NET code (${summary}). ` +
      `Load it before analysing code in this area.\n---\n\n${body(a)}\n`;

    const agent =
      `---\nname: oc-${a}-reviewer\ndescription: ${title} specialist for analysing OrchardCore and .NET code (${summary}).\n` +
      `model: sonnet\ndisallowedTools: Agent, Task\n---\n\n` +
      `You are the ${title.toLowerCase()} specialist of a code analysis. Analyse only your area, in the modules ` +
      `the lead gives you. Do not modify source code and do not write files. When you are done, give the lead ` +
      `your findings as JSON in the format below: in your final reply, or as a message to the lead when you work as a teammate.\n\n${findingsFormat.trim()}\n\n${body(a)}\n`;
    files[`subagents/.claude/agents/oc-${a}-reviewer.md`] = agent;
    files[`team/.claude/agents/oc-${a}-reviewer.md`] = agent;
  }
  return files;
}
