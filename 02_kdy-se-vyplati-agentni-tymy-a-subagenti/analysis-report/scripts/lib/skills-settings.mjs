// Prints the workspace settings for skills mode: the common settings plus the non-oc skill restriction.
// Usage: node skills-settings.mjs <workspace-settings.json> [baseline-probe.jsonl]
import { readFileSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// Skills that "disableBundledSkills" does not switch off (CLI 2.1.318); kept even without a probe.
const RESIDUAL = ['design', 'doctor', 'plugin-authoring'];

/** The skills array of the init event (first line with type system / subtype init), or null. */
export function probeSkills(text) {
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let event;
    try { event = JSON.parse(line); } catch { continue; }
    if (event?.type === 'system' && event?.subtype === 'init') return Array.isArray(event.skills) ? event.skills : null;
  }
  return null;
}

export function nonOcSkills(probeFile, warn = () => {}) {
  const names = new Set(RESIDUAL);
  let skills = null;
  if (probeFile && existsSync(probeFile)) skills = probeSkills(readFileSync(probeFile, 'utf8'));
  if (skills === null) {
    warn(`baseline probe ${probeFile ?? '(none)'} is missing or has no readable init event; using only the built-in skill list`);
  } else {
    for (const s of skills) {
      const name = typeof s === 'string' ? s : s?.name;
      if (name && !name.startsWith('oc-')) names.add(name);
    }
  }
  return [...names].sort();
}

export function skillsSettings(base, probeFile, warn) {
  const out = structuredClone(base);
  out.disableBundledSkills = true;
  out.permissions ??= {};
  out.permissions.deny = [...(out.permissions.deny ?? []), ...nonOcSkills(probeFile, warn).map((n) => `Skill(${n})`)];
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const base = JSON.parse(readFileSync(process.argv[2], 'utf8'));
  const warn = (m) => process.stderr.write(`WARN: ${m}\n`);
  process.stdout.write(JSON.stringify(skillsSettings(base, process.argv[3], warn), null, 2) + '\n');
}
