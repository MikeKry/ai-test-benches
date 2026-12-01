#!/usr/bin/env node
// Merges the judge verdicts and the key into the judgments (decoded run names).
// Usage: REVIEW_SET=<set> node scripts/review/collect.mjs found      found verdicts -> <review-dir>/found/judged.json
//                                                                       (the adjudication pool is built from it)
//        REVIEW_SET=<set> node scripts/review/collect.mjs [adjudication]  everything -> <review-dir>/judgments.json
//        REVIEW_SET=<set> node scripts/review/collect.mjs report     report-quality scores -> <review-dir>/report/judged.json
//        node scripts/review/collect.mjs extract <session.json> <verdict.json> <packet.md>   (used by judge.sh)
//        node scripts/review/collect.mjs fresh <packet.md> <verdict.json>   exit 0 when the verdict is for this packet
// Fails on a missing or stale verdict, an unknown run code or finding id, a malformed entry, a changed truth, an
// adjudication pool that no longer matches the found verdicts, or a judge session with another model.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readJson } from '../lib/common.mjs';
import { loadTruth, truthHash } from '../lib/truthset.mjs';
import { byFindingId, isMain, parseVerdict, reviewDir, reviewSet, sha256 } from './common.mjs';

export const VERDICTS = ['valid', 'invalid', 'disputed'];
export const DEFAULT_JUDGE_MODEL = 'claude-opus-5-5';

const isText = (v) => typeof v === 'string';
const sameList = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

/** The verdict object of a judge session, stamped with the sha256 of the packet it judged. */
export function extractVerdict(session, packetText) {
  if (session?.is_error) throw new Error(`judge session is_error (${session.subtype ?? 'no subtype'}): ${String(session.result ?? '').slice(0, 200)}`);
  if (session?.subtype && session.subtype !== 'success') throw new Error(`judge session ended with ${session.subtype}`);
  return { ...parseVerdict(session?.result), packetSha256: sha256(packetText) };
}

/** True when the verdict was made for exactly this packet text. */
export const isFresh = (verdict, packetText) => Boolean(verdict?.packetSha256) && verdict.packetSha256 === sha256(packetText);

function checkTruth(truth, manifest, label) {
  if (!truth) return;
  const ids = truth.map((t) => t.id);
  if (manifest.truthIds && !sameList(manifest.truthIds, ids)) {
    throw new Error(`${label}: truth item ids (${manifest.truthIds.join(', ')}) differ from the current truth (${ids.join(', ')})`);
  }
  if (manifest.truthHash !== truthHash(truth)) throw new Error(`${label}: the truth changed since it was built (truthHash differs)`);
}

function foundEntries(id, item, verdict, codes) {
  if (!verdict) throw new Error(`missing verdict for truth item ${id}`);
  if (!item.sha256 || verdict.packetSha256 !== item.sha256) throw new Error(`${id}: stale verdict (not made for the current packet; re-judge it)`);
  if (verdict.truth_id !== undefined && verdict.truth_id !== id) throw new Error(`${id}: verdict is for ${verdict.truth_id}`);
  if (!Array.isArray(verdict.runs)) throw new Error(`${id}: verdict has no "runs" array`);
  const field = item.kind === 'decoy' ? 'fellForDecoy' : 'found';
  const out = {};
  for (const r of verdict.runs) {
    if (!codes.includes(r?.code)) throw new Error(`${id}: unknown run code ${r?.code}`);
    if (out[r.code]) throw new Error(`${id}: run ${r.code} judged twice`);
    // A decoy verdict may use "found" for "fellForDecoy" (and vice versa); the stated field wins.
    const value = r[field] ?? r[field === 'found' ? 'fellForDecoy' : 'found'];
    if (typeof value !== 'boolean') throw new Error(`${id}: run ${r.code} has no boolean "${field}"`);
    const named = r.findings ?? [];
    if (!Array.isArray(named)) throw new Error(`${id}: run ${r.code} findings is not an array`);
    const alias = item.alias?.[r.code] ?? {};
    const findings = named.map((p) => {
      if (!alias[p]) throw new Error(`${id}: run ${r.code} names finding ${p}, which the packet did not show`);
      return alias[p];
    });
    if (value && findings.length === 0) throw new Error(`${id}: run ${r.code} is ${field}=true but names no finding`);
    if (!value && findings.length > 0) throw new Error(`${id}: run ${r.code} is ${field}=false but names findings ${named.join(', ')}`);
    out[r.code] = { kind: item.kind, [field]: value, findings: [...new Set(findings)].sort(byFindingId), reason: isText(r.reason) ? r.reason : '' };
  }
  for (const c of codes) if (!out[c]) throw new Error(`${id}: no entry for run ${c}`);
  return out;
}

/**
 * The found verdicts, decoded to run finding ids, and per run code the satisfying findings, the decoy hits and
 * the adjudication pool (every finding that satisfies no truth item and is no decoy hit).
 * found: found/manifest.json; foundVerdicts: { truth_id: verdict }; truth (optional): checked against the manifest.
 */
export function collectFound({ key, found, foundVerdicts, truth = null }) {
  checkTruth(truth, found, 'found manifest');
  const ids = Object.keys(found.items);
  if (truth && !sameList(ids, truth.map((t) => t.id))) throw new Error(`found manifest: item ids (${ids.join(', ')}) differ from the truth ids`);
  const codes = Object.keys(key.codes).sort();
  const items = Object.fromEntries(ids.map((id) => [id, foundEntries(id, found.items[id], foundVerdicts[id], codes)]));
  const runs = {};
  for (const code of codes) {
    const info = found.runs[code];
    if (!info) throw new Error(`found manifest has no run ${code}`);
    const satisfying = new Set();
    const decoyHits = new Set();
    for (const id of ids) for (const f of items[id][code].findings) (found.items[id].kind === 'decoy' ? decoyHits : satisfying).add(f);
    const all = info.findingIds ?? [];
    if (all.length !== info.findingsTotal) throw new Error(`found manifest: run ${code} lists ${all.length} finding ids for ${info.findingsTotal} findings`);
    for (const f of [...satisfying, ...decoyHits]) if (!all.includes(f)) throw new Error(`run ${code}: judged finding ${f} is not one of its findings`);
    runs[code] = {
      findingsTotal: info.findingsTotal,
      satisfying: [...satisfying].sort(byFindingId),
      decoyHits: [...decoyHits].filter((f) => !satisfying.has(f)).sort(byFindingId),
      pool: all.filter((f) => !satisfying.has(f) && !decoyHits.has(f)).sort(byFindingId),
    };
  }
  return { truthHash: found.truthHash, truthIds: found.truthIds ?? ids, items, runs };
}

function adjudicationEntries(code, m, verdict) {
  if (m.sample.length === 0) return [];
  if (!verdict) throw new Error(`missing verdict for adjudication ${code}`);
  if (!m.sha256 || verdict.packetSha256 !== m.sha256) throw new Error(`adjudication ${code}: stale verdict (not made for the current packet; re-judge it)`);
  if (verdict.code !== undefined && verdict.code !== code) throw new Error(`adjudication ${code}: verdict is for ${verdict.code}`);
  if (!Array.isArray(verdict.findings)) throw new Error(`adjudication ${code}: verdict has no "findings" array`);
  const alias = m.alias ?? {};
  if (!sameList(Object.values(alias), m.sample)) throw new Error(`adjudication ${code}: packet ids do not cover the sample`);
  const out = new Map();
  for (const f of verdict.findings) {
    const id = alias[f?.id];
    if (!id) throw new Error(`adjudication ${code}: unknown finding ${f?.id}`);
    if (out.has(id)) throw new Error(`adjudication ${code}: finding ${f.id} judged twice`);
    if (!VERDICTS.includes(f.verdict)) throw new Error(`adjudication ${code}: finding ${f.id} has verdict ${f.verdict}`);
    const dupP = f.duplicateOf ?? null;
    if (dupP !== null && (!alias[dupP] || dupP === f.id)) throw new Error(`adjudication ${code}: ${f.id} duplicateOf unknown finding ${dupP}`);
    out.set(id, { id, verdict: f.verdict, duplicateOf: dupP === null ? null : alias[dupP], reason: isText(f.reason) ? f.reason : '' });
  }
  for (const id of m.sample) if (!out.has(id)) throw new Error(`adjudication ${code}: no entry for finding ${id}`);
  return m.sample.map((id) => out.get(id));
}

/**
 * key: { seed, codes: { R01: run } }; found: found/manifest.json; adjudication: adjudicate/manifest.json;
 * foundVerdicts: { truth_id: verdict }; adjVerdicts: { code: verdict }; truth: the current merged truth.
 * Returns the judgments object.
 */
export function collect({ set, key, found, adjudication, foundVerdicts, adjVerdicts, truth = null, judge = null }) {
  const judged = collectFound({ key, found, foundVerdicts, truth });
  checkTruth(truth, adjudication, 'adjudication manifest');
  if (adjudication.truthHash !== found.truthHash) throw new Error('adjudication manifest: built for another truth than the found packets (truthHash differs)');
  const runs = {};
  for (const code of Object.keys(key.codes).sort()) {
    const m = adjudication.runs?.[code];
    if (!m) throw new Error(`adjudication manifest has no run ${code}`);
    const j = judged.runs[code];
    if (!sameList(m.pool, j.pool) || m.poolSize !== j.pool.length) {
      throw new Error(`adjudication ${code}: its pool differs from the one the found verdicts give; rebuild the adjudication packets`);
    }
    for (const id of m.sample) if (!j.pool.includes(id)) throw new Error(`adjudication ${code}: sampled finding ${id} is not in the adjudication pool`);
    const items = Object.fromEntries(Object.keys(found.items).map((id) => [id, judged.items[id][code]]));
    runs[key.codes[code]] = {
      code,
      findingsTotal: j.findingsTotal,
      satisfying: j.satisfying,
      decoyHits: j.decoyHits,
      items,
      adjudication: {
        poolSize: j.pool.length,
        sampleSize: m.sample.length,
        pool: j.pool,
        findings: adjudicationEntries(code, m, adjVerdicts[code]),
      },
    };
  }
  return { set, truthHash: found.truthHash, truthIds: judged.truthIds, judge, runs };
}

/**
 * The report-quality scores per run name. manifest: report/manifest.json; verdicts: { code: verdict }.
 * A run without REPORT.md scores 1 on every criterion. overall = mean of the criteria.
 */
export function collectReports({ key, manifest, verdicts }) {
  const criteria = manifest.criteria;
  if (!Array.isArray(criteria) || criteria.length === 0) throw new Error('report manifest has no criteria');
  const runs = {};
  for (const code of Object.keys(key.codes).sort()) {
    const m = manifest.runs?.[code];
    if (!m) throw new Error(`report manifest has no run ${code}`);
    let scores;
    let reasons;
    if (!m.hasReport) {
      scores = Object.fromEntries(criteria.map((c) => [c, 1]));
      reasons = Object.fromEntries(criteria.map((c) => [c, 'no REPORT.md']));
    } else {
      const v = verdicts[code];
      if (!v) throw new Error(`missing verdict for report ${code}`);
      if (!m.sha256 || v.packetSha256 !== m.sha256) throw new Error(`report ${code}: stale verdict (not made for the current packet; re-judge it)`);
      if (v.code !== undefined && v.code !== code) throw new Error(`report ${code}: verdict is for ${v.code}`);
      scores = {};
      for (const c of criteria) {
        const s = v.scores?.[c];
        if (!Number.isInteger(s) || s < 1 || s > 5) throw new Error(`report ${code}: score ${c} is ${JSON.stringify(s)}, not a whole number 1-5`);
        scores[c] = s;
      }
      const extra = Object.keys(v.scores ?? {}).filter((c) => !criteria.includes(c));
      if (extra.length) throw new Error(`report ${code}: unknown criteria ${extra.join(', ')}`);
      reasons = Object.fromEntries(criteria.map((c) => [c, isText(v.reasons?.[c]) ? v.reasons[c] : '']));
    }
    const overall = criteria.reduce((s, c) => s + scores[c], 0) / criteria.length;
    runs[key.codes[code]] = { code, hasReport: m.hasReport, scores, overall, reasons };
  }
  return { criteria, runs };
}

/**
 * Judge cost and models. entries: [{ name, status: 'ok' | 'failed' | 'superseded', session }].
 * Every session behind a verdict must report only `model` in modelUsage. Cost and time count the current and the
 * failed sessions; superseded ones (re-judged after the packet changed) are reported apart.
 */
export function sessionStats(entries, model = DEFAULT_JUDGE_MODEL) {
  let cost = 0;
  let failedCost = 0;
  let supersededCost = 0;
  let durationMs = 0;
  let failed = 0;
  const perSession = [];
  for (const { name, status, session } of entries) {
    const c = session?.total_cost_usd ?? 0;
    if (status === 'superseded') {
      supersededCost += c;
      continue;
    }
    cost += c;
    durationMs += session?.duration_ms ?? 0;
    if (status === 'failed') {
      failed++;
      failedCost += c;
      continue;
    }
    const models = Object.keys(session?.modelUsage ?? {});
    if (models.length === 0) throw new Error(`${name}: judge session has no modelUsage`);
    for (const m of models) if (m !== model) throw new Error(`${name}: judge session used ${m}, not ${model}`);
    perSession.push({ name, models, costUsd: c });
  }
  const r4 = (x) => Number(x.toFixed(4));
  return {
    model,
    sessions: perSession.length,
    costUsd: r4(cost),
    failedSessions: failed,
    failedCostUsd: r4(failedCost),
    supersededCostUsd: r4(supersededCost),
    durationS: Math.round(durationMs / 1000),
    perSession,
  };
}

/** Session files of a packet directory as sessionStats entries. */
function sessionEntries(dir, sub) {
  const d = join(dir, sub);
  if (!existsSync(d)) return [];
  const out = [];
  for (const f of readdirSync(d).sort()) {
    const m = f.match(/^(.+)\.session(?:\.(failed|superseded)-\d+)?\.json$/);
    if (!m) continue;
    // A current session whose packet is gone (no longer sampled) counts as superseded.
    const status = m[2] ?? (existsSync(join(d, `${m[1]}.md`)) ? 'ok' : 'superseded');
    out.push({ name: `${sub}/${m[1]}`, status, session: readJson(join(d, f)) });
  }
  return out;
}

function readVerdicts(dir) {
  if (!existsSync(dir)) return {};
  return Object.fromEntries(
    readdirSync(dir)
      .filter((f) => f.endsWith('.verdict.json'))
      .map((f) => [f.replace(/\.verdict\.json$/, ''), readJson(join(dir, f))]),
  );
}

/** The packet files on disk must be the ones the manifest describes. */
function checkPacketFiles(dir, sub, entries) {
  for (const [name, sha] of entries) {
    if (!sha) continue;
    const file = join(dir, sub, `${name}.md`);
    if (!existsSync(file) || sha256(readFileSync(file, 'utf8')) !== sha) throw new Error(`${sub}/${name}.md does not match ${sub}/manifest.json; rebuild the packets`);
  }
}

if (isMain(import.meta.url)) {
  const args = process.argv.slice(2);
  try {
    if (args[0] === 'extract') {
      const session = JSON.parse(readFileSync(args[1], 'utf8'));
      const verdict = extractVerdict(session, readFileSync(args[3], 'utf8'));
      writeFileSync(args[2], JSON.stringify(verdict, null, 2) + '\n');
      console.log(`  ok, $${(session.total_cost_usd ?? 0).toFixed(2)}`);
    } else if (args[0] === 'fresh') {
      const verdict = existsSync(args[2]) ? readJson(args[2]) : null;
      process.exit(isFresh(verdict, readFileSync(args[1], 'utf8')) ? 0 : 1);
    } else {
      const set = reviewSet();
      const dir = reviewDir(set);
      const need = (f) => {
        const v = readJson(join(dir, f));
        if (!v) throw new Error(`missing ${join(dir, f)}`);
        return v;
      };
      const key = need('key.json');
      if (args[0] === 'report') {
        const manifest = need('report/manifest.json');
        checkPacketFiles(dir, 'report', Object.entries(manifest.runs ?? {}).map(([c, m]) => [c, m.sha256]));
        const judge = sessionStats(sessionEntries(dir, 'report'), process.env.JUDGE_MODEL || DEFAULT_JUDGE_MODEL);
        const reports = collectReports({ key, manifest, verdicts: readVerdicts(join(dir, 'report')) });
        writeFileSync(join(dir, 'report', 'judged.json'), JSON.stringify({ set, ...reports, judge }, null, 2) + '\n');
        console.log(`report scores for ${Object.keys(reports.runs).length} runs in ${join(dir, 'report', 'judged.json')}; judge cost $${judge.costUsd} (${judge.sessions} sessions)`);
        process.exit(0);
      }
      const truth = loadTruth(set);
      const found = need('found/manifest.json');
      checkPacketFiles(dir, 'found', Object.entries(found.items).map(([id, it]) => [id, it.sha256]));
      const foundVerdicts = readVerdicts(join(dir, 'found'));
      if (args[0] === 'found') {
        const judged = collectFound({ key, found, foundVerdicts, truth });
        writeFileSync(join(dir, 'found', 'judged.json'), JSON.stringify({ set, ...judged }, null, 2) + '\n');
        const pools = Object.entries(judged.runs).map(([c, r]) => `${c} pool ${r.pool.length}`).join(', ');
        console.log(`found verdicts for ${Object.keys(judged.items).length} items in ${join(dir, 'found', 'judged.json')} (${pools})`);
      } else if (args[0] === undefined || args[0] === 'adjudication') {
        const adjudication = need('adjudicate/manifest.json');
        checkPacketFiles(dir, 'adjudicate', Object.entries(adjudication.runs ?? {}).map(([c, m]) => [c, m.sha256]));
        const judge = sessionStats([...sessionEntries(dir, 'found'), ...sessionEntries(dir, 'adjudicate')], process.env.JUDGE_MODEL || DEFAULT_JUDGE_MODEL);
        const judgments = collect({ set, key, found, adjudication, foundVerdicts, adjVerdicts: readVerdicts(join(dir, 'adjudicate')), truth, judge });
        writeFileSync(join(dir, 'judgments.json'), JSON.stringify(judgments, null, 2) + '\n');
        console.log(`judgments for ${Object.keys(judgments.runs).length} runs in ${join(dir, 'judgments.json')}; judge cost $${judge.costUsd} (${judge.sessions} sessions, failed $${judge.failedCostUsd}, superseded $${judge.supersededCostUsd})`);
      } else {
        throw new Error(`unknown command ${args[0]}`);
      }
    }
  } catch (e) {
    console.error(`ERROR: ${e.message}`);
    process.exit(1);
  }
}
