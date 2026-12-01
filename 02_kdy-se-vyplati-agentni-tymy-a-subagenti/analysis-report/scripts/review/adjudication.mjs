#!/usr/bin/env node
// Adjudication packets (precision sample). Runs AFTER the found verdicts are judged and collected
// (`collect.mjs found` writes found/judged.json): per run code the pool is every finding that satisfies no truth
// item and is no decoy hit (near-truth candidates that did not satisfy are in it); a reproducible random sample of
// up to 20 pool findings (seeded by the run code) is shown with the code around its lines from the snapshot.
// Usage: REVIEW_SET=<set> node scripts/review/adjudication.mjs
// Writes <review-dir>/adjudicate/<code>.md and <review-dir>/adjudicate/manifest.json (pool, sample, packet ids
// P1..Pn and their finding ids, packet sha256, truth ids and hash).
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readJson } from '../lib/common.mjs';
import { loadTruth, truthHash } from '../lib/truthset.mjs';
import { MAX_SPAN } from '../lib/match.mjs';
import { byFindingId, excerpt, fence, isMain, reviewDir, reviewSet, seededShuffle, sha256, snapshotReader } from './common.mjs';
import { eligibleRuns, loadCodedRuns, loadOrCreateKey } from './runs.mjs';
import { formatFinding, langOf } from './packets.mjs';

export const SAMPLE_SIZE = 20;
export const ADJ_MARGIN = 15;

/** Up to n ids, chosen by mulberry32 over sha256(code); independent of input order; returned in id order. */
export function samplePool(code, ids, n = SAMPLE_SIZE) {
  const sorted = [...ids].sort(byFindingId);
  return seededShuffle(sorted, code).slice(0, n).sort(byFindingId);
}

/** { code: { pool, poolSize, sample } } from the collected found verdicts (found/judged.json). */
export function planAdjudication(judged) {
  return Object.fromEntries(
    Object.entries(judged.runs)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([code, r]) => {
        const pool = [...r.pool].sort(byFindingId);
        return [code, { pool, poolSize: pool.length, sample: samplePool(code, pool) }];
      }),
  );
}

/** { text, alias: { P1: F id }, sha256 } for the sampled findings of one run (in sample order). */
export function buildAdjudicationPacket(code, findings, readFile) {
  const alias = Object.fromEntries(findings.map((f, i) => [`P${i + 1}`, f.id]));
  const blocks = findings.map((f, i) => {
    const text = readFile(f.file);
    const to = Math.min(f.endLine ?? f.line, f.line + MAX_SPAN) + ADJ_MARGIN;
    const code = text === null
      ? '(file not found in the snapshot)'
      : fence(excerpt(text, f.line - ADJ_MARGIN, to), langOf(f.file));
    return `${formatFinding(f, `P${i + 1}`)}\n\n**Code** (\`${f.file}\`, ${ADJ_MARGIN} lines of context):\n\n${code}`;
  });
  const text = [
    `# Adjudication packet: run ${code}`,
    '',
    `Findings of run ${code}, sampled at random from those that satisfy no known bug. Judge each on its own.`,
    '',
    blocks.join('\n\n---\n\n'),
    '',
    '# Answer',
    '',
    `Answer with one JSON object with "code": "${code}" and one entry per finding (${Object.keys(alias).join(', ')}).`,
    '',
  ].join('\n');
  return { text, alias, sha256: sha256(text) };
}

if (isMain(import.meta.url)) {
  const set = reviewSet();
  const dir = reviewDir(set);
  const judged = readJson(join(dir, 'found', 'judged.json'));
  if (!judged) {
    console.error(`ERROR: missing ${join(dir, 'found', 'judged.json')}; judge the found packets and run collect.mjs found first`);
    process.exit(1);
  }
  const truth = loadTruth(set);
  if (judged.truthHash !== truthHash(truth)) {
    console.error('ERROR: the truth changed since the found verdicts were collected (truthHash differs); rebuild the packets');
    process.exit(1);
  }
  const key = loadOrCreateKey(dir, eligibleRuns(set));
  const runs = loadCodedRuns(set, key);
  const readFile = snapshotReader(set);
  const plan = planAdjudication(judged);
  mkdirSync(join(dir, 'adjudicate'), { recursive: true });
  const manifest = { set, truthHash: judged.truthHash, truthIds: judged.truthIds, runs: {} };
  for (const r of runs) {
    const p = plan[r.code];
    if (!p) throw new Error(`found/judged.json has no run ${r.code}`);
    const file = join(dir, 'adjudicate', `${r.code}.md`);
    if (p.sample.length === 0) {
      if (existsSync(file)) rmSync(file);
      manifest.runs[r.code] = { ...p, alias: {}, sha256: null };
      continue;
    }
    const packet = buildAdjudicationPacket(r.code, p.sample.map((id) => r.findings.find((f) => f.id === id)), readFile);
    writeFileSync(file, packet.text);
    manifest.runs[r.code] = { ...p, alias: packet.alias, sha256: packet.sha256 };
  }
  writeFileSync(join(dir, 'adjudicate', 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  const lines = Object.entries(manifest.runs).map(([c, m]) => `  ${c}: pool ${m.poolSize}, sample ${m.sample.length}`);
  console.log(`${Object.values(manifest.runs).filter((m) => m.sample.length).length} adjudication packets in ${join(dir, 'adjudicate')}\n${lines.join('\n')}`);
}
