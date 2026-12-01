#!/usr/bin/env node
// Report-quality packets: one per run code, with the run's findings listed compactly and its REPORT.md in full,
// both redacted (mode words). The judge scores the report on the rubric in judge-report.md.
// Usage: REVIEW_SET=<set> node scripts/review/report-packets.mjs
// Writes <review-dir>/report/<code>.md and <review-dir>/report/manifest.json (packet sha256 per code).
// A run without REPORT.md gets no packet; collect.mjs scores it 1 on every criterion.
//
// The findings keep their run ids (F1..Fn), because the report refers to them; the report shows the number of
// findings anyway.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../lib/common.mjs';
import { anonymize, isMain, reviewDir, reviewSet, sha256 } from './common.mjs';
import { eligibleRuns, loadCodedRuns, loadOrCreateKey } from './runs.mjs';

export const CRITERIA = ['faithful', 'structure', 'actionable', 'prioritized', 'clear'];

const cellText = (s) => anonymize(String(s ?? '')).replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();
const where = (f) => `${f.file}:${f.line}${f.endLine && f.endLine !== f.line ? `-${f.endLine}` : ''}`;

/** A fence longer than any backtick run in the text. */
function wrap(text, lang) {
  const longest = Math.max(2, ...[...String(text).matchAll(/`+/g)].map((m) => m[0].length));
  const f = '`'.repeat(longest + 1);
  return `${f}${lang}\n${text}\n${f}`;
}

/** The packet text for one run. */
export function reportPacket(code, findings, report) {
  const rows = findings.map((f) => `| ${f.id} | \`${cellText(where(f))}\` | ${f.area} | ${f.severity} | ${cellText(f.title)} |`);
  return [
    `# Report packet: run ${code}`,
    '',
    `## findings.json (${findings.length} findings)`,
    '',
    '| id | location | area | severity | title |',
    '|---|---|---|---|---|',
    ...rows,
    '',
    '## REPORT.md',
    '',
    wrap(anonymize(report).replace(/\r\n/g, '\n').trimEnd(), 'markdown'),
    '',
    '# Answer',
    '',
    `Score the report of run ${code} as instructed, as a single JSON object with "code": "${code}".`,
    '',
  ].join('\n');
}

if (isMain(import.meta.url)) {
  const set = reviewSet();
  const dir = reviewDir(set);
  const runs = eligibleRuns(set);
  if (runs.length === 0) {
    console.error(`ERROR: no eligible runs in results/${set}`);
    process.exit(1);
  }
  const key = loadOrCreateKey(dir, runs);
  const out = join(dir, 'report');
  rmSync(out, { recursive: true, force: true, maxRetries: 3 });
  mkdirSync(out, { recursive: true });
  const manifest = { set, criteria: CRITERIA, runs: {} };
  for (const { code, run, findings } of loadCodedRuns(set, key)) {
    const file = join(ROOT, 'results', set, run, 'REPORT.md');
    if (!existsSync(file) || readFileSync(file, 'utf8').trim() === '') {
      manifest.runs[code] = { hasReport: false, sha256: null, findingsTotal: findings.length };
      continue;
    }
    const text = reportPacket(code, findings, readFileSync(file, 'utf8'));
    writeFileSync(join(out, `${code}.md`), text);
    manifest.runs[code] = { hasReport: true, sha256: sha256(text), findingsTotal: findings.length };
  }
  writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  const missing = Object.entries(manifest.runs).filter(([, r]) => !r.hasReport).map(([c]) => c);
  console.log(`report packets for ${Object.keys(manifest.runs).length - missing.length} runs in ${out}${missing.length ? `; no REPORT.md: ${missing.join(', ')}` : ''}`);
}
