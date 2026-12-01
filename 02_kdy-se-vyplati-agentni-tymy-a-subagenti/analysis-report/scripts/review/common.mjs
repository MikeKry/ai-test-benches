// Shared pieces of the blind judge pipeline: review directory, seeded RNG, anonymization,
// snapshot code excerpts and verdict parsing.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT } from '../lib/common.mjs';

/** REVIEW_SET (default test). */
export const reviewSet = () => process.env.REVIEW_SET || 'test';

/** REVIEW_DIR (relative to the repo) or review/ for the test set, review-<set>/ for any other set. */
export function reviewDir(set = reviewSet()) {
  return join(ROOT, process.env.REVIEW_DIR || (set === 'test' ? 'review' : `review-${set}`));
}

export const snapshotDir = (set) => join(process.env.BENCH_HOME || 'D:/bench-v4', 'snapshots', set);

/** mulberry32: a small seeded PRNG returning floats in [0, 1). */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The first 32 bits of sha256(text) as the PRNG seed. */
export const seedFrom = (text) => createHash('sha256').update(String(text)).digest().readUInt32BE(0);

/** Fisher-Yates over a copy, driven by mulberry32(sha256(seedText)). Input order matters, so callers sort first. */
export function seededShuffle(xs, seedText) {
  const rnd = mulberry32(seedFrom(seedText));
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Natural order of finding ids (F2 before F10, P2 before P10). */
export const byFindingId = (a, b) => Number(a.slice(1)) - Number(b.slice(1));

// Words that could reveal how a run was produced (mode names, agent names and their roles).
const MODE_TOKEN = new RegExp(
  [
    String.raw`\boc-[a-z]+(?:-[a-z]+)*-reviewer\w*`,
    String.raw`\b(?:baseline|mega|skill|sub[- ]?agent|team|orchestrator)\w*`,
    String.raw`\blead\b`,
    String.raw`\bspecialists?\b`,
    String.raw`\breviewers?\b`,
    String.raw`\bteammates?\b`,
    String.raw`\bsubagents?\b`,
  ].join('|'),
  'gi',
);

export const anonymize = (text) => String(text).replace(MODE_TOKEN, '[redacted]');

/** anonymize outside fenced code blocks; code inside ``` fences (snapshot excerpts) stays verbatim. */
export function redact(text) {
  return String(text)
    .split(/(```[\s\S]*?```)/g)
    .map((part, i) => (i % 2 ? part : anonymize(part)))
    .join('');
}

export const sha256 = (text) => createHash('sha256').update(String(text)).digest('hex');

/** Packet-local ids P1..Pn for a list of { code, id } in display order: { code: { P1: id } }. */
export function packetAliases(entries) {
  const alias = {};
  entries.forEach((e, i) => ((alias[e.code] ??= {})[`P${i + 1}`] = e.id));
  return alias;
}

/** Numbered lines from..to (1-based, clamped to the file). */
export function excerpt(text, from, to) {
  const lines = text.split(/\r?\n/);
  const start = Math.max(1, from);
  const end = Math.min(lines.length, to);
  const width = String(end).length;
  const out = [];
  for (let n = start; n <= end; n++) out.push(`${String(n).padStart(width)} | ${lines[n - 1]}`);
  return out.join('\n');
}

/** Reads files of a snapshot from its committed HEAD (never from a working copy); null when missing. */
export function snapshotReader(set) {
  const dir = snapshotDir(set);
  const cache = new Map();
  return (path) => {
    if (!cache.has(path)) {
      let text = null;
      try {
        text = execFileSync('git', ['-C', dir, 'show', `HEAD:${path}`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
      } catch {
        text = null;
      }
      cache.set(path, text);
    }
    return cache.get(path);
  };
}

/** The JSON object in a judge's answer: tolerant to prose and code fences around it. */
export function parseVerdict(text) {
  const s = String(text ?? '');
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('no JSON object in the answer');
  return JSON.parse(s.slice(start, end + 1));
}

/** True when the module at moduleUrl is the script node was started with. */
export const isMain = (moduleUrl) =>
  Boolean(process.argv[1]) && resolve(fileURLToPath(moduleUrl)).toLowerCase() === resolve(process.argv[1]).toLowerCase();

export const fence =(body, lang = '') => '```' + lang + '\n' + body + '\n```';
