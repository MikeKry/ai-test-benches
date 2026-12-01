import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CRITERIA, reportPacket } from '../review/report-packets.mjs';
import { collectReports } from '../review/collect.mjs';
import { sha256 } from '../review/common.mjs';
import { reportFromPacket, buildCards } from '../review/human-page.mjs';
import { reportPairs } from '../review/human-sample.mjs';
import { compare } from '../review/human-compare.mjs';
import { runMetrics, HYPOTHESES, COMPARED } from '../lib/aggregate.mjs';

const findings = [
  { id: 'F1', file: 'src/A.cs', line: 10, endLine: 12, area: 'security', severity: 'high', title: 'Missing check | from the security reviewer' },
  { id: 'F2', file: 'src/B.cs', line: 5, area: 'quality', severity: 'low', title: 'Dead code' },
];
const report = '# Report\n\nThe security specialist found F1.\n\n```csharp\nvar x = 1;\n```\n';

test('reportPacket lists findings, redacts mode words and fences the report safely', () => {
  const p = reportPacket('R02', findings, report);
  assert.match(p, /## findings\.json \(2 findings\)/);
  assert.match(p, /\| F1 \| `src\/A\.cs:10-12` \| security \| high \| Missing check \\\| from the security \[redacted\] \|/);
  assert.doesNotMatch(p, /specialist|reviewer/);
  assert.match(p, /^````markdown$/m); // longer than the ``` inside the report
  assert.match(p, /"code": "R02"/);
  assert.equal(reportFromPacket(p), '# Report\n\nThe security [redacted] found F1.\n\n```csharp\nvar x = 1;\n```');
});

const key = { seed: 's', codes: { R01: 'mega_1', R02: 'team_1', R03: 'baseline_1' } };
const scores = { faithful: 4, structure: 5, actionable: 3, prioritized: 4, clear: 4 };
function setup() {
  const manifest = {
    criteria: CRITERIA,
    runs: { R01: { hasReport: true, sha256: 'a' }, R02: { hasReport: true, sha256: 'b' }, R03: { hasReport: false, sha256: null } },
  };
  const verdicts = {
    R01: { code: 'R01', scores, reasons: { faithful: 'ok' }, packetSha256: 'a' },
    R02: { code: 'R02', scores: { ...scores, clear: 2 }, reasons: {}, packetSha256: 'b' },
  };
  return { manifest, verdicts };
}

test('collectReports decodes runs, averages the criteria and scores a missing report 1', () => {
  const { manifest, verdicts } = setup();
  const r = collectReports({ key, manifest, verdicts });
  assert.deepEqual(r.criteria, CRITERIA);
  assert.equal(r.runs.mega_1.overall, 4);
  assert.equal(r.runs.mega_1.reasons.faithful, 'ok');
  assert.equal(r.runs.team_1.overall, 3.6);
  assert.equal(r.runs.baseline_1.overall, 1);
  assert.equal(r.runs.baseline_1.hasReport, false);
});

test('collectReports fails on stale, missing or malformed verdicts', () => {
  const { manifest, verdicts } = setup();
  assert.throws(() => collectReports({ key, manifest, verdicts: { ...verdicts, R01: { ...verdicts.R01, packetSha256: 'x' } } }), /stale/);
  assert.throws(() => collectReports({ key, manifest, verdicts: { R02: verdicts.R02 } }), /missing verdict for report R01/);
  assert.throws(() => collectReports({ key, manifest, verdicts: { ...verdicts, R01: { ...verdicts.R01, scores: { ...scores, clear: 4.5 } } } }), /whole number/);
  assert.throws(() => collectReports({ key, manifest, verdicts: { ...verdicts, R01: { ...verdicts.R01, scores: { ...scores, style: 3 } } } }), /unknown criteria/);
  assert.throws(() => collectReports({ key, manifest, verdicts: { ...verdicts, R01: { ...verdicts.R01, code: 'R02' } } }), /is for R02/);
});

test('runMetrics carries report quality, null when not judged; H5 and the comparison include it', () => {
  const judgment = { items: {}, satisfying: [], findingsTotal: 0, adjudication: { poolSize: 0, sampleSize: 0, findings: [] } };
  const m = runMetrics({ truth: [], judgment, report: { overall: 3.6, scores: { ...scores, clear: 2 } } });
  assert.equal(m.report_quality, 3.6);
  assert.equal(m.report_clear, 2);
  assert.equal(runMetrics({ truth: [], judgment }).report_quality, null);
  assert.ok(COMPARED.includes('report_quality'));
  assert.deepEqual(HYPOTHESES.find((h) => h.id === 'H5'), { id: 'H5', a: ['subagents', 'team'], b: ['mega', 'skills'], metrics: ['report_quality'] });
});

test('reportPairs draws pairs within a round, skips ties, is deterministic and names the better side', () => {
  const runs = {};
  const codes = {};
  let n = 0;
  for (const round of [1, 2, 3]) {
    for (const [i, mode] of ['baseline', 'mega', 'skills', 'subagents', 'team'].entries()) {
      const code = `R${String(++n).padStart(2, '0')}`;
      codes[code] = `${mode}_${round}`;
      runs[`${mode}_${round}`] = { code, overall: round === 3 ? 3 : 1 + i * 0.5 }; // round 3: all tied
    }
  }
  const pairs = reportPairs({ runs }, { codes }, 'seed');
  assert.equal(pairs.length, 5);
  for (const p of pairs) {
    const [a, b] = p.codes.map((c) => codes[c]);
    assert.equal(a.split('_')[1], b.split('_')[1], 'same round');
    assert.notEqual(a.split('_')[1], '3', 'tied round gives no pairs');
    assert.equal(p.decision, p.overall[0] > p.overall[1] ? 'A' : 'B');
  }
  assert.equal(new Set(pairs.map((p) => p.key)).size, 5);
  assert.deepEqual(reportPairs({ runs }, { codes }, 'seed'), pairs);
  assert.deepEqual(reportPairs(null, { codes }, 'seed'), []);
});

test('report cards show both reports and the judge side; compare reports the pair rate apart', () => {
  const pa = reportPacket('R01', findings, '# A report');
  const pb = reportPacket('R02', findings, '# B report');
  const sample = [{ key: 'report-R01-R02', type: 'report', code: 'R01+R02', codes: ['R01', 'R02'], overall: [4, 3.2], decision: 'A' }];
  const [card] = buildCards(sample, { found: {}, adjudication: {}, report: { R01: pa, R02: pb } });
  assert.deepEqual(card.options, ['A', 'B']);
  assert.equal(card.judge.value, 'A');
  assert.match(card.findings[0].text, /## Report A\n\n# A report/);
  assert.match(card.findings[1].text, /# B report/);
  const r = compare([{ key: 'report-R01-R02', agree: false }, { key: 'found-T01-R01', agree: true }]);
  assert.equal(r.report.n, 1);
  assert.equal(r.report.disagree, 1);
  assert.equal(r.exceeded, false);
  assert.ok(sha256('x'));
});
