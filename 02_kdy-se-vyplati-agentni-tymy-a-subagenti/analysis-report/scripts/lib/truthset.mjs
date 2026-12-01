// The ground truth of a set. For the test set, the user's hidden bugs are merged in only when
// BENCH_HIDDEN_TRUTH points at their file (scoring time); before that, nothing reads it.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, readJson } from './common.mjs';
import { validateTruth } from './truth.mjs';

export function mergeTruth(items, hiddenFile) {
  if (!hiddenFile) return items;
  const hidden = JSON.parse(readFileSync(hiddenFile, 'utf8'));
  if (!Array.isArray(hidden)) throw new Error('hidden truth: not an array');
  for (const h of hidden) {
    if (h?.kind !== 'hidden' || !/^H\d+$/.test(h?.id ?? '')) {
      throw new Error(`hidden truth: ${h?.id} must have kind "hidden" and an id starting with H`);
    }
  }
  const ids = new Set(items.map((t) => t.id));
  for (const h of hidden) if (ids.has(h.id)) throw new Error(`duplicate id ${h.id}`);
  return [...items, ...hidden];
}

/** The merged truth of a set, validated (throws on any problem). */
export function loadTruth(set, { root = ROOT, hiddenFile = set === 'test' ? process.env.BENCH_HIDDEN_TRUTH || null : null } = {}) {
  const items = readJson(join(root, 'groundtruth', set, 'bugs.json'));
  if (!Array.isArray(items)) throw new Error(`no groundtruth/${set}/bugs.json`);
  const merged = mergeTruth(items, hiddenFile);
  const errors = validateTruth(merged);
  if (errors.length) throw new Error(`invalid truth for set ${set}:\n  ${errors.join('\n  ')}`);
  return merged;
}

/** sha256 of the merged truth; manifests and judgments record it so later steps can detect a changed truth. */
export const truthHash = (truth) => createHash('sha256').update(JSON.stringify(truth)).digest('hex');
