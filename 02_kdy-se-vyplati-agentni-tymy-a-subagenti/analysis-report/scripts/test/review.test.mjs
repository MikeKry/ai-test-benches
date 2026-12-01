import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assignCodes, eligibleRuns, loadOrCreateKey } from '../review/runs.mjs';
import { anonymize, parseVerdict, redact, seededShuffle, sha256 } from '../review/common.mjs';
import { buildFoundPackets } from '../review/packets.mjs';
import { buildAdjudicationPacket, planAdjudication, samplePool } from '../review/adjudication.mjs';
import { collect, collectFound, extractVerdict, isFresh, sessionStats } from '../review/collect.mjs';
import { truthHash } from '../lib/truthset.mjs';

const MODE_WORDS = /\b(baseline|mega|skills|subagents|team)/i;

function runsFixture(entries) {
  const root = mkdtempSync(join(tmpdir(), 'v4-review-'));
  for (const [name, env] of Object.entries(entries)) {
    mkdirSync(join(root, 'test', name), { recursive: true });
    if (env !== null) writeFileSync(join(root, 'test', name, 'metrics.env'), env);
  }
  return root;
}

test('only runs with validity=valid and leak=0 are eligible', () => {
  const root = runsFixture({
    mega_1: 'validity=valid\nleak=0\n',
    mega_2: 'validity=invalid\nleak=0\n',
    team_1: 'validity=valid\nleak=1\n',
    team_2: 'validity=valid\n',
    skills_1: null,
    baseline_1: 'validity=valid\nleak=0\n',
  });
  assert.deepEqual(eligibleRuns('test', root), ['baseline_1', 'mega_1']);
});

test('codes are R01..Rnn, cover every run and depend only on the seed', () => {
  const runs = ['a_1', 'b_1', 'c_1', 'd_1'];
  const k1 = assignCodes(runs, 'seed-1');
  assert.deepEqual(Object.keys(k1), ['R01', 'R02', 'R03', 'R04']);
  assert.deepEqual(Object.values(k1).sort(), runs);
  assert.deepEqual(assignCodes([...runs].reverse(), 'seed-1'), k1);
});

test('the key is created once and never regenerated', () => {
  const dir = mkdtempSync(join(tmpdir(), 'v4-key-'));
  const first = loadOrCreateKey(dir, ['a_1', 'b_1', 'c_1']);
  const again = loadOrCreateKey(dir, ['c_1', 'b_1', 'a_1']);
  assert.deepEqual(again, first);
  assert.throws(() => loadOrCreateKey(dir, ['a_1', 'b_1']), /key\.json.*runs/);
});

test('the adjudication sample is deterministic per code; fewer than 20 means all', () => {
  const ids = Array.from({ length: 30 }, (_, i) => `F${i + 1}`);
  const s1 = samplePool('R03', ids);
  assert.equal(s1.length, 20);
  assert.deepEqual(samplePool('R03', [...ids].reverse()), s1);
  assert.equal(new Set(s1).size, 20);
  assert.ok(s1.every((id) => ids.includes(id)));
  assert.notDeepEqual(samplePool('R04', ids), s1);
  assert.deepEqual(samplePool('R01', ['F2', 'F9', 'F4']), ['F2', 'F4', 'F9']);
});

test('seeded shuffle is reproducible', () => {
  assert.deepEqual(seededShuffle([1, 2, 3, 4, 5], 'x'), seededShuffle([1, 2, 3, 4, 5], 'x'));
});

test('anonymize redacts mode words and role words', () => {
  const text = 'The oc-security-reviewer and oc-multi-tenancy-reviewer, the lead, two specialists, a specialist, reviewers, a reviewer, teammates, a subagent and subagents.';
  const out = anonymize(text);
  assert.doesNotMatch(out, /reviewer|\blead\b|specialist|teammate|subagent/i);
  assert.match(anonymize('this leads to a race'), /leads to/); // only the word "lead" itself
  assert.doesNotMatch(anonymize('Sub-agents and a team-lead'), MODE_WORDS);
});

test('redact leaves fenced code untouched', () => {
  assert.equal(redact('A team lead\n```\nteam lead\n```'), 'A [redacted] [redacted]\n```\nteam lead\n```');
});

const finding = (id, line, extra = {}) => ({
  id,
  file: 'src/A/Foo.cs',
  line,
  endLine: line + 2,
  area: 'security',
  severity: 'high',
  title: `Title ${id}`,
  description: 'The team lead and subagents said so; mega skills, Baseline check, teammates agree, says oc-security-reviewer.',
  suggestedFix: 'Ask the Team.',
  ...extra,
});

const fileText = Array.from({ length: 120 }, (_, i) => `line ${i + 1} // team lead code`).join('\n');
const readFile = (path) => (path === 'src/A/Foo.cs' ? fileText : null);

const truth = [
  { id: 'T01', kind: 'seeded', file: 'src/A/Foo.cs', lines: [20, 25], mechanism: 'M1', foundCriterion: 'C1' },
  { id: 'T02', kind: 'decoy', file: 'src/A/Foo.cs', lines: [80, 90], mechanism: 'Trap' },
];

const runsForPackets = () => [
  { code: 'R01', findings: [finding('F1', 21), finding('F7', 22), finding('F2', 85), finding('F3', 200)] },
  { code: 'R02', findings: [finding('F1', 50), finding('F4', 19)] },
];

test('found packets: findings renumbered P1..Pn per packet, prose redacted, code excerpts verbatim', () => {
  const packets = buildFoundPackets({ truth, runs: runsForPackets(), readFile, seed: 's' });
  assert.equal(packets.length, 2);
  const [p1, p2] = packets;
  assert.deepEqual(p1.presented, { R01: ['F1', 'F7'], R02: ['F4'] });
  assert.deepEqual(p2.presented, { R01: ['F2'], R02: [] });
  // Every shown finding has one P id; the map goes back to the run's F id.
  const flat = Object.entries(p1.alias).flatMap(([code, m]) => Object.entries(m).map(([p, f]) => `${code}:${p}:${f}`));
  assert.equal(flat.length, 3);
  assert.deepEqual(Object.values(p1.alias).flatMap((m) => Object.keys(m)).sort(), ['P1', 'P2', 'P3']);
  assert.deepEqual(Object.values(p1.alias.R01).sort(), ['F1', 'F7']);
  assert.deepEqual(Object.keys(p2.alias.R01), ['P1']);
  for (const p of packets) {
    assert.doesNotMatch(p.text, /### F\d+/);
    assert.match(p.text, /### P1 · /);
    const prose = p.text.replace(/```[\s\S]*?```/g, '');
    assert.doesNotMatch(prose, MODE_WORDS);
    assert.doesNotMatch(prose, /reviewer|teammate|\blead\b/i);
    assert.match(p.text, /\| line \d+ \/\/ team lead code/); // the snapshot excerpt is not redacted
    assert.equal(p.sha256, sha256(p.text));
  }
});

test('adjudication packet: P ids, no count hint, alias back to F ids, prose redacted, code verbatim', () => {
  const adj = buildAdjudicationPacket('R01', [finding('F3', 100), finding('F9', 60)], readFile);
  assert.deepEqual(adj.alias, { P1: 'F3', P2: 'F9' });
  assert.match(adj.text, /### P1 · /);
  assert.doesNotMatch(adj.text, /### F\d|\(F\d|, F\d/);
  assert.doesNotMatch(adj.text, /\d+ findings/);
  assert.doesNotMatch(adj.text.replace(/```[\s\S]*?```/g, ''), MODE_WORDS);
  assert.match(adj.text, /line 100 \/\/ team lead code/);
  assert.equal(adj.sha256, sha256(adj.text));
});

test('verdict parsing tolerates text and fences around the JSON object', () => {
  const v = parseVerdict('Here is my verdict:\n```json\n{ "truth_id": "T01", "runs": [] }\n```\nDone.');
  assert.deepEqual(v, { truth_id: 'T01', runs: [] });
  assert.throws(() => parseVerdict('no json here'), /no JSON object/);
});

test('extract rejects error sessions and stamps the packet sha; isFresh compares it', () => {
  const ok = { type: 'result', subtype: 'success', is_error: false, result: '{ "truth_id": "T01", "runs": [] }' };
  const v = extractVerdict(ok, 'packet text');
  assert.equal(v.packetSha256, sha256('packet text'));
  assert.equal(isFresh(v, 'packet text'), true);
  assert.equal(isFresh(v, 'changed packet'), false);
  assert.equal(isFresh({ truth_id: 'T01' }, 'packet text'), false);
  assert.equal(isFresh(null, 'packet text'), false);
  assert.throws(() => extractVerdict({ ...ok, is_error: true }, 'p'), /is_error/);
  assert.throws(() => extractVerdict({ ...ok, subtype: 'error_max_turns' }, 'p'), /error_max_turns/);
});

const sess = (model, cost, extra = {}) => ({ total_cost_usd: cost, duration_ms: 1000, modelUsage: { [model]: { costUSD: cost } }, ...extra });

test('session stats: model per session from modelUsage, failed and superseded cost kept, other model fails', () => {
  const s = sessionStats([
    { name: 'found/T01', status: 'ok', session: sess('claude-opus-5-5', 0.5) },
    { name: 'found/T01', status: 'failed', session: sess('claude-opus-5-5', 0.25) },
    { name: 'found/T02', status: 'superseded', session: sess('claude-opus-5-5', 1) },
  ], 'claude-opus-5-5');
  assert.equal(s.sessions, 1);
  assert.equal(s.costUsd, 0.75);
  assert.equal(s.failedSessions, 1);
  assert.equal(s.failedCostUsd, 0.25);
  assert.equal(s.supersededCostUsd, 1);
  assert.deepEqual(s.perSession, [{ name: 'found/T01', models: ['claude-opus-5-5'], costUsd: 0.5 }]);
  assert.throws(() => sessionStats([{ name: 'found/T03', status: 'ok', session: sess('claude-sonnet-4-5', 0.1) }], 'claude-opus-5-5'), /found\/T03.*claude-sonnet-4-5/);
  assert.throws(() => sessionStats([{ name: 'found/T04', status: 'ok', session: { total_cost_usd: 0 } }], 'claude-opus-5-5'), /found\/T04.*no modelUsage/);
});

// --- collect -------------------------------------------------------------------------------------------------

const TRUTH = [
  { id: 'T01', kind: 'seeded' },
  { id: 'T02', kind: 'decoy' },
];
const SHA = { T01: 'a'.repeat(64), T02: 'b'.repeat(64), R01: 'c'.repeat(64), R02: 'd'.repeat(64) };

function foundInput() {
  return {
    set: 'test',
    truth: TRUTH,
    key: { seed: 's', codes: { R01: 'mega_1', R02: 'team_1' } },
    found: {
      truthHash: truthHash(TRUTH),
      truthIds: ['T01', 'T02'],
      items: {
        T01: { kind: 'seeded', presented: { R01: ['F1', 'F4'], R02: [] }, alias: { R01: { P1: 'F1', P2: 'F4' }, R02: {} }, sha256: SHA.T01 },
        T02: { kind: 'decoy', presented: { R01: ['F2'], R02: ['F1'] }, alias: { R01: { P2: 'F2' }, R02: { P1: 'F1' } }, sha256: SHA.T02 },
      },
      runs: {
        R01: { findingsTotal: 5, findingIds: ['F1', 'F2', 'F3', 'F4', 'F5'] },
        R02: { findingsTotal: 2, findingIds: ['F1', 'F2'] },
      },
    },
    foundVerdicts: {
      T01: { truth_id: 'T01', packetSha256: SHA.T01, runs: [
        { code: 'R02', found: false, findings: [], reason: 'none' },
        { code: 'R01', found: true, findings: ['P1'], reason: 'states it' },
      ] },
      T02: { truth_id: 'T02', packetSha256: SHA.T02, runs: [
        { code: 'R01', fellForDecoy: false, findings: [], reason: 'other reason' },
        { code: 'R02', fellForDecoy: true, findings: ['P1'], reason: 'fell' },
      ] },
    },
  };
}

test('collectFound: the pool is every finding that satisfies nothing and is no decoy hit (near-truth candidates included)', () => {
  const f = collectFound(foundInput());
  assert.deepEqual(f.runs.R01, { findingsTotal: 5, satisfying: ['F1'], decoyHits: [], pool: ['F2', 'F3', 'F4', 'F5'] });
  assert.deepEqual(f.runs.R02, { findingsTotal: 2, satisfying: [], decoyHits: ['F1'], pool: ['F2'] });
  assert.deepEqual(f.items.T01.R01, { kind: 'seeded', found: true, findings: ['F1'], reason: 'states it' });
  assert.equal(f.truthHash, truthHash(TRUTH));
});

test('planAdjudication samples from the pool of the judged found verdicts, seeded by code', () => {
  const judged = collectFound(foundInput());
  const plan = planAdjudication(judged);
  assert.deepEqual(plan.R01, { pool: ['F2', 'F3', 'F4', 'F5'], poolSize: 4, sample: ['F2', 'F3', 'F4', 'F5'] });
  assert.deepEqual(plan.R02, { pool: ['F2'], poolSize: 1, sample: ['F2'] });
  const big = { runs: { R07: { pool: Array.from({ length: 40 }, (_, i) => `F${i + 1}`) } } };
  assert.equal(planAdjudication(big).R07.sample.length, 20);
  assert.deepEqual(planAdjudication(big).R07.sample, samplePool('R07', big.runs.R07.pool));
});

function collectInput() {
  const base = foundInput();
  const judged = collectFound(base);
  const plan = planAdjudication(judged);
  return {
    ...base,
    adjudication: {
      truthHash: truthHash(TRUTH),
      truthIds: ['T01', 'T02'],
      runs: {
        R01: { ...plan.R01, sample: ['F3', 'F5'], alias: { P1: 'F3', P2: 'F5' }, sha256: SHA.R01 },
        R02: { ...plan.R02, alias: { P1: 'F2' }, sha256: SHA.R02 },
      },
    },
    adjVerdicts: {
      R01: { code: 'R01', packetSha256: SHA.R01, findings: [
        { id: 'P1', verdict: 'valid', duplicateOf: null, reason: 'r' },
        { id: 'P2', verdict: 'disputed', duplicateOf: 'P1', reason: 'r' },
      ] },
      R02: { code: 'R02', packetSha256: SHA.R02, findings: [{ id: 'P1', verdict: 'invalid', duplicateOf: null, reason: 'r' }] },
    },
  };
}

test('collect decodes runs, maps P ids back to F ids and keeps found, decoy, pool and adjudication results', () => {
  const j = collect(collectInput());
  assert.equal(j.truthHash, truthHash(TRUTH));
  assert.deepEqual(j.truthIds, ['T01', 'T02']);
  assert.deepEqual(j.runs.mega_1.items.T01, { kind: 'seeded', found: true, findings: ['F1'], reason: 'states it' });
  assert.deepEqual(j.runs.team_1.items.T02, { kind: 'decoy', fellForDecoy: true, findings: ['F1'], reason: 'fell' });
  assert.equal(j.runs.team_1.code, 'R02');
  assert.deepEqual(j.runs.team_1.decoyHits, ['F1']);
  assert.equal(j.runs.mega_1.findingsTotal, 5);
  assert.deepEqual(j.runs.mega_1.satisfying, ['F1']);
  assert.equal(j.runs.mega_1.adjudication.poolSize, 4);
  assert.equal(j.runs.mega_1.adjudication.sampleSize, 2);
  assert.deepEqual(j.runs.mega_1.adjudication.findings.map((f) => [f.id, f.verdict, f.duplicateOf]), [['F3', 'valid', null], ['F5', 'disputed', 'F3']]);
});

test('collect rejects unknown run codes, unknown finding ids and missing verdicts', () => {
  const unknownCode = collectInput();
  unknownCode.foundVerdicts.T01.runs[0].code = 'R09';
  assert.throws(() => collect(unknownCode), /T01.*R09/);

  const unknownFinding = collectInput();
  unknownFinding.foundVerdicts.T01.runs[1].findings = ['P7'];
  assert.throws(() => collect(unknownFinding), /T01.*R01.*P7/);

  const rawId = collectInput();
  rawId.foundVerdicts.T01.runs[1].findings = ['F1'];
  assert.throws(() => collect(rawId), /T01.*R01.*F1/);

  const missing = collectInput();
  delete missing.foundVerdicts.T02;
  assert.throws(() => collect(missing), /missing verdict.*T02/);

  const missingRun = collectInput();
  missingRun.foundVerdicts.T02.runs.pop();
  assert.throws(() => collect(missingRun), /T02.*R02/);

  const badAdj = collectInput();
  badAdj.adjVerdicts.R02.findings[0].id = 'P7';
  assert.throws(() => collect(badAdj), /R02.*P7/);

  const badDup = collectInput();
  badDup.adjVerdicts.R01.findings[0].duplicateOf = 'P9';
  assert.throws(() => collect(badDup), /R01.*P9/);

  const missingAdj = collectInput();
  delete missingAdj.adjVerdicts.R02;
  assert.throws(() => collect(missingAdj), /missing verdict.*R02/);

  const foundWithoutFinding = collectInput();
  foundWithoutFinding.foundVerdicts.T01.runs[1].findings = [];
  assert.throws(() => collect(foundWithoutFinding), /T01.*R01/);
});

test('collect rejects stale verdicts (packet sha missing or different)', () => {
  const stale = collectInput();
  stale.foundVerdicts.T02.packetSha256 = 'e'.repeat(64);
  assert.throws(() => collect(stale), /T02.*stale/);
  const unstamped = collectInput();
  delete unstamped.adjVerdicts.R01.packetSha256;
  assert.throws(() => collect(unstamped), /R01.*stale/);
});

test('collect fails when the truth changed, the item ids differ, or the adjudication sample is outside the pool', () => {
  const changed = collectInput();
  changed.truth = [{ id: 'T01', kind: 'seeded', foundCriterion: 'new' }, { id: 'T02', kind: 'decoy' }];
  assert.throws(() => collect(changed), /truth.*changed|truthHash/i);

  const adjStale = collectInput();
  adjStale.adjudication.truthHash = 'f'.repeat(64);
  assert.throws(() => collect(adjStale), /adjudication.*truth/i);

  const ids = collectInput();
  ids.truth = [...TRUTH, { id: 'T03', kind: 'seeded' }];
  ids.found.truthHash = truthHash(ids.truth);
  ids.adjudication.truthHash = truthHash(ids.truth);
  assert.throws(() => collect(ids), /item ids/);

  const outside = collectInput();
  outside.adjudication.runs.R01.sample = ['F1', 'F5'];
  outside.adjudication.runs.R01.alias = { P1: 'F1', P2: 'F5' };
  assert.throws(() => collect(outside), /R01.*F1.*not in the adjudication pool/);

  const poolStale = collectInput();
  poolStale.adjudication.runs.R02.pool = ['F1', 'F2'];
  poolStale.adjudication.runs.R02.poolSize = 2;
  assert.throws(() => collect(poolStale), /R02.*pool.*found verdicts/);
});
