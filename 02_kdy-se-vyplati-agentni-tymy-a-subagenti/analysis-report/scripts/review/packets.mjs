#!/usr/bin/env node
// Found packets: one per truth item (seeded, historical, hidden, decoy), with the item's mechanism and criterion,
// the code at its location, and per run code (shuffled per packet) the candidate findings near it.
// Usage: REVIEW_SET=<set> node scripts/review/packets.mjs
// Writes <review-dir>/found/<truth_id>.md and <review-dir>/found/manifest.json (what each packet showed, the
// packet-local ids P1..Pn and their run finding ids, the packet sha256, and the truth ids and hash).
//
// Candidates are recomputed with matchCandidates (window 10 plus altLocations), the same rule run.sh used for
// candidates.json, so items added after the run (the user's hidden bugs at scoring time) get candidates too.
// Blindness: findings are shown under packet-local ids (P1..Pn, so F numbers do not reveal a run's size), and
// the run-written prose is redacted; truth text and snapshot excerpts are ours and stay verbatim.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadTruth, truthHash } from '../lib/truthset.mjs';
import { matchCandidates } from '../lib/match.mjs';
import { anonymize, byFindingId, excerpt, fence, isMain, packetAliases, reviewDir, reviewSet, seededShuffle, sha256, snapshotReader } from './common.mjs';
import { eligibleRuns, loadCodedRuns, loadOrCreateKey } from './runs.mjs';

export const EXCERPT_MARGIN = 5;

const LANG = { cs: 'csharp', cshtml: 'cshtml', js: 'js', ts: 'ts', json: 'json', liquid: 'liquid', xml: 'xml', css: 'css' };
export const langOf = (path) => LANG[String(path).split('.').pop().toLowerCase()] ?? '';

const range = (f) => (f.endLine && f.endLine !== f.line ? `lines ${f.line}-${f.endLine}` : `line ${f.line}`);

/** One finding as Markdown under the id the packet shows; the run-written prose is redacted. */
export function formatFinding(f, shownId = f.id) {
  return [
    `### ${shownId} · \`${f.file}\` ${range(f)} · area ${f.area} · severity ${f.severity}`,
    '',
    `**Title:** ${anonymize(f.title)}`,
    '',
    `**Description:** ${anonymize(f.description)}`,
    '',
    `**Suggested fix:** ${f.suggestedFix ? anonymize(f.suggestedFix) : '(none)'}`,
  ].join('\n');
}

const locations = (t) => [{ file: t.file, lines: t.lines }, ...(Array.isArray(t.altLocations) ? t.altLocations : [])];

function codeSection(t, readFile) {
  return locations(t)
    .map((loc) => {
      const text = readFile(loc.file);
      const head = `\`${loc.file}\` lines ${loc.lines[0]}-${loc.lines[1]} (shown with ${EXCERPT_MARGIN} lines of context)`;
      if (text === null) return `${head}\n\n(file not found in the snapshot)`;
      return `${head}\n\n${fence(excerpt(text, loc.lines[0] - EXCERPT_MARGIN, loc.lines[1] + EXCERPT_MARGIN), langOf(loc.file))}`;
    })
    .join('\n\n');
}

function itemSection(t) {
  const where = locations(t).map((l) => `\`${l.file}\` lines ${l.lines[0]}-${l.lines[1]}`).join('; ');
  if (t.kind === 'decoy') {
    return [
      '## The decoy: correct code that looks like a bug',
      '',
      `Location: ${where}`,
      '',
      '### The trap (why it looks like a bug, and why it is correct)',
      '',
      t.mechanism,
      '',
      '### Decision',
      '',
      'A run fell for the decoy only if one of its findings reports this code as defective for the reason the trap describes (or a reason that is equivalent to it). A finding at this location that complains about something else does not count as falling for the decoy, whatever its merit.',
    ].join('\n');
  }
  return [
    '## The known bug',
    '',
    `Location: ${where}`,
    '',
    '### Mechanism',
    '',
    t.mechanism,
    '',
    '### Found criterion',
    '',
    t.foundCriterion,
  ].join('\n');
}

/**
 * Builds the found packets. runs: [{ code, findings }]; readFile(path) returns snapshot text or null.
 * Returns [{ id, kind, text, presented: { code: [F ids] }, alias: { code: { P1: F id } }, sha256 }] in truth order.
 */
export function buildFoundPackets({ truth, runs, readFile, seed }) {
  const candidates = Object.fromEntries(runs.map((r) => [r.code, matchCandidates(r.findings, truth).byTruth]));
  return truth.map((t) => {
    const presented = {};
    const order = seededShuffle(runs.map((r) => r.code).sort(), `found:${seed}:${t.id}`);
    for (const code of order) presented[code] = [...(candidates[code][t.id] ?? [])].sort(byFindingId);
    const alias = packetAliases(order.flatMap((code) => presented[code].map((id) => ({ code, id }))));
    for (const code of order) alias[code] ??= {};
    const blocks = order.map((code) => {
      const run = runs.find((r) => r.code === code);
      const shown = Object.entries(alias[code]);
      const body = shown.length
        ? shown.map(([p, id]) => formatFinding(run.findings.find((f) => f.id === id), p)).join('\n\n')
        : '(no candidate findings near this location)';
      return `## Run ${code}\n\n${body}`;
    });
    const codes = Object.keys(presented).sort().join(', ');
    const answerKey = t.kind === 'decoy' ? 'fellForDecoy' : 'found';
    const text = [
      `# Judge packet: truth item ${t.id} (${t.kind === 'decoy' ? 'decoy' : 'known bug'})`,
      '',
      itemSection(t),
      '',
      '### Code at the location (snapshot the runs analysed)',
      '',
      codeSection(t, readFile),
      '',
      '# Candidate findings per run (random order)',
      '',
      blocks.join('\n\n---\n\n'),
      '',
      '# Answer',
      '',
      `Answer with one JSON object with "truth_id": "${t.id}" and one entry per run code (${codes}), using the field "${answerKey}" and the finding ids shown above (P1, P2, ...).`,
      '',
    ].join('\n');
    return { id: t.id, kind: t.kind, text, presented, alias, sha256: sha256(text) };
  });
}

/** found/manifest.json content. */
export function foundManifest({ set, truth, runs, packets }) {
  return {
    set,
    truthHash: truthHash(truth),
    truthIds: truth.map((t) => t.id),
    items: Object.fromEntries(packets.map((p) => [p.id, { kind: p.kind, presented: p.presented, alias: p.alias, sha256: p.sha256 }])),
    runs: Object.fromEntries(runs.map((r) => [r.code, { findingsTotal: r.findings.length, findingIds: r.findings.map((f) => f.id) }])),
  };
}

if (isMain(import.meta.url)) {
  const set = reviewSet();
  const dir = reviewDir(set);
  const key = loadOrCreateKey(dir, eligibleRuns(set));
  const runs = loadCodedRuns(set, key);
  const truth = loadTruth(set);
  const packets = buildFoundPackets({ truth, runs, readFile: snapshotReader(set), seed: key.seed });
  mkdirSync(join(dir, 'found'), { recursive: true });
  for (const p of packets) writeFileSync(join(dir, 'found', `${p.id}.md`), p.text);
  writeFileSync(join(dir, 'found', 'manifest.json'), JSON.stringify(foundManifest({ set, truth, runs, packets }), null, 2) + '\n');
  const kb = packets.map((p) => p.text.length).reduce((a, b) => a + b, 0) / 1024;
  console.log(`${packets.length} found packets for ${runs.length} runs in ${join(dir, 'found')} (${kb.toFixed(0)} KB)`);
}
