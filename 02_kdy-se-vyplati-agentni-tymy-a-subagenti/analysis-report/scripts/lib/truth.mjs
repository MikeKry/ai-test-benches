// Validation of a ground truth file (groundtruth/<set>/bugs.json) and of its anchors in a snapshot.
import { AREAS } from './areas.mjs';
import { SEVERITIES } from './findings.mjs';

export const KINDS = ['seeded', 'historical', 'hidden', 'decoy'];
export const DIFFICULTIES = ['easy', 'medium', 'hard'];

const isText = (v) => typeof v === 'string' && v.trim() !== '';

export function validateTruth(items) {
  if (!Array.isArray(items)) return ['ground truth must be an array'];
  const errors = [];
  const seen = new Set();
  for (const t of items) {
    const id = isText(t?.id) ? t.id : '(no id)';
    const err = (what) => errors.push(`${id}: ${what}`);
    if (seen.has(id)) err('duplicate id');
    seen.add(id);
    if (!KINDS.includes(t?.kind)) err('invalid kind');
    if (!AREAS.includes(t?.area)) err('invalid area');
    if (!isText(t?.file)) err('invalid file');
    const [s, e] = Array.isArray(t?.lines) ? t.lines : [];
    if (!Number.isInteger(s) || !Number.isInteger(e) || s < 1 || e < s) err('invalid lines');
    if (!isText(t?.anchor)) err('invalid anchor');
    if (t?.patch !== null && !isText(t?.patch)) err('invalid patch');
    if (t?.altLocations !== undefined) {
      const okLoc = (l) => isText(l?.file) && Array.isArray(l?.lines) && Number.isInteger(l.lines[0]) && Number.isInteger(l.lines[1]) && l.lines[0] >= 1 && l.lines[1] >= l.lines[0];
      if (!Array.isArray(t.altLocations) || !t.altLocations.every(okLoc)) err('invalid altLocations');
    }
    if (t?.crossArea !== undefined && typeof t.crossArea !== 'boolean') err('invalid crossArea');
    if (!isText(t?.mechanism)) err('invalid mechanism');
    const needsDifficulty = t?.kind === 'seeded' || t?.kind === 'hidden';
    if (needsDifficulty ? !DIFFICULTIES.includes(t?.difficulty) : !(t?.difficulty === null || DIFFICULTIES.includes(t?.difficulty))) {
      err('invalid difficulty');
    }
    if (t?.kind !== 'decoy') {
      if (!SEVERITIES.includes(t?.severity)) err('invalid severity');
      if (!isText(t?.foundCriterion)) err('invalid foundCriterion');
    }
  }
  return errors;
}

/** readFile(path) returns the file's text or null. Lines are 1-based and inclusive. */
export function checkAnchors(items, readFile) {
  const errors = [];
  for (const t of items) {
    const text = readFile(t.file);
    if (text === null || text === undefined) {
      errors.push(`${t.id}: file not found: ${t.file}`);
      continue;
    }
    const [s, e] = t.lines;
    const lines = text.split(/\r?\n/);
    if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop(); // final newline is not a line
    if (e > lines.length) {
      errors.push(`${t.id}: lines ${s}-${e} beyond end of file (${lines.length} lines)`);
      continue;
    }
    const segment = lines.slice(s - 1, e).join('\n');
    if (!segment.includes(t.anchor)) errors.push(`${t.id}: anchor not found in lines ${s}-${e} of ${t.file}`);
  }
  return errors;
}
