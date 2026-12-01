import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizePath, parseFindingsText, validateFindings } from '../lib/findings.mjs';

const good = {
  file: 'src/OrchardCore.Modules/OrchardCore.Lists/Services/X.cs',
  line: 10,
  area: 'performance',
  severity: 'high',
  title: 'N+1 query',
  description: 'Loads each item separately.',
  suggestedFix: 'Batch the query.',
};

test('parses strict JSON without marking it lenient', () => {
  const r = parseFindingsText(JSON.stringify({ findings: [good] }));
  assert.equal(r.lenient, false);
  assert.equal(r.data.findings.length, 1);
});

test('parses fenced JSON with trailing commas leniently', () => {
  const r = parseFindingsText('```json\n{ "findings": [ {"a": 1}, ], }\n```');
  assert.equal(r.lenient, true);
  assert.deepEqual(r.data, { findings: [{ a: 1 }] });
});

test('returns null data for text that is not JSON', () => {
  const r = parseFindingsText('no json here');
  assert.equal(r.data, null);
});

test('normalizes absolute Windows paths to repository paths', () => {
  assert.equal(normalizePath('D:\\bench-v4\\workspaces\\dev_mega_1\\src\\A\\B.cs'), 'src/A/B.cs');
  assert.equal(normalizePath('./src/A/B.cs'), 'src/A/B.cs');
  assert.equal(normalizePath('src/A/B.cs'), 'src/A/B.cs');
});

test('keeps valid findings, numbers them and defaults endLine', () => {
  const r = validateFindings({ findings: [good] });
  assert.deepEqual(r.errors, []);
  assert.equal(r.findings[0].id, 'F1');
  assert.equal(r.findings[0].endLine, 10);
  assert.equal(r.topLevelArray, false);
});

test('drops invalid findings with an error naming the fields', () => {
  const r = validateFindings({ findings: [{ ...good, area: 'style', line: 0 }, good] });
  assert.equal(r.findings.length, 1);
  assert.equal(r.findings[0].id, 'F2');
  assert.match(r.errors[0], /finding 1: invalid line, area/);
});

test('accepts a top-level array but flags it', () => {
  const r = validateFindings([good]);
  assert.equal(r.findings.length, 1);
  assert.equal(r.topLevelArray, true);
});

test('reports a missing findings array', () => {
  const r = validateFindings({ items: [] });
  assert.deepEqual(r.findings, []);
  assert.match(r.errors[0], /no "findings" array/);
});

test('cuts at the OrchardCore segment even when the workspace root contains src or test', () => {
  assert.equal(
    normalizePath('C:\\src\\bench\\ws\\src\\OrchardCore.Modules\\A\\B.cs'),
    'src/OrchardCore.Modules/A/B.cs',
  );
  assert.equal(
    normalizePath('/home/u/test/proj/test/OrchardCore.Tests/X.cs'),
    'test/OrchardCore.Tests/X.cs',
  );
  assert.equal(normalizePath('src//OrchardCore.Modules///A.cs'), 'src/OrchardCore.Modules/A.cs');
});

test('trailing-comma repair leaves string contents alone', () => {
  const r = parseFindingsText('{"findings":[{"title":"a, ]"},]}');
  assert.equal(r.lenient, true);
  assert.equal(r.data.findings[0].title, 'a, ]');
  const e = parseFindingsText('{"findings":[{"title":"q \\", }"},]}');
  assert.equal(e.data.findings[0].title, 'q ", }');
});

test('coerces recoverable formatting and reports it', () => {
  const r = validateFindings({
    findings: [
      { ...good, line: '12', endLine: '15' },
      { ...good, endLine: null },
      { ...good, area: 'Security', severity: 'HIGH' },
      { ...good, line: 20, endLine: 18 },
    ],
  });
  assert.deepEqual(r.errors, []);
  assert.equal(r.findings.length, 4);
  assert.equal(r.findings[0].line, 12);
  assert.equal(r.findings[0].endLine, 15);
  assert.equal(r.findings[1].endLine, 10);
  assert.equal(r.findings[2].area, 'security');
  assert.equal(r.findings[2].severity, 'high');
  assert.equal(r.findings[3].line, 18);
  assert.equal(r.findings[3].endLine, 20);
  assert.ok(r.coerced.includes('finding 1: line from string'));
  assert.ok(r.coerced.includes('finding 1: endLine from string'));
  assert.ok(r.coerced.includes('finding 2: endLine null ignored'));
  assert.ok(r.coerced.includes('finding 3: area lowercased'));
  assert.ok(r.coerced.includes('finding 3: severity lowercased'));
  assert.ok(r.coerced.includes('finding 4: line and endLine swapped'));
});

test('coerced is empty for clean input and non-recoverable values stay errors', () => {
  assert.deepEqual(validateFindings({ findings: [good] }).coerced, []);
  const r = validateFindings({ findings: [{ ...good, line: '1x', area: 'Style' }] });
  assert.equal(r.findings.length, 0);
  assert.match(r.errors[0], /invalid line, area/);
});
