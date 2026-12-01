import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchCandidates, MAX_SPAN } from '../lib/match.mjs';

const truth = [
  { id: 'D01', file: 'src/A/B.cs', lines: [40, 46] },
  { id: 'D02', file: 'src/A/C.cs', lines: [10, 10] },
];
const f = (id, file, line, endLine = line) => ({ id, file, line, endLine });

test('matches findings in the same file within the window, case-insensitively', () => {
  const r = matchCandidates([f('F1', 'src/a/b.cs', 30), f('F2', 'src/A/B.cs', 56), f('F3', 'src/A/B.cs', 20)], truth, 10);
  assert.deepEqual(r.byTruth.D01, ['F1', 'F2']);
  assert.deepEqual(r.unmatched, ['F3']);
});

test('a finding range that spans the bug matches', () => {
  const r = matchCandidates([f('F1', 'src/A/C.cs', 1, 30)], truth, 0);
  assert.deepEqual(r.byTruth.D02, ['F1']);
});

test('a huge span is capped at MAX_SPAN', () => {
  assert.equal(MAX_SPAN, 50);
  const t2 = [{ id: 'D05', file: 'src/A/B.cs', lines: [51, 51] }, { id: 'D06', file: 'src/A/B.cs', lines: [52, 52] }];
  const r2 = matchCandidates([f('F1', 'src/A/B.cs', 1, 99999)], t2, 0);
  assert.deepEqual(r2.byTruth, { D05: ['F1'], D06: [] });
});

test('alternative locations of a truth item also produce candidates', () => {
  const t = [{ id: 'D04', file: 'src/A/Startup.cs', lines: [5, 5], altLocations: [{ file: 'src/B/Entries.cs', lines: [30, 40] }] }];
  const r = matchCandidates([f('F1', 'src/B/Entries.cs', 35), f('F2', 'src/A/Startup.cs', 5), f('F3', 'src/B/Entries.cs', 90)], t, 0);
  assert.deepEqual(r.byTruth.D04, ['F1', 'F2']);
  assert.deepEqual(r.unmatched, ['F3']);
});

test('every truth item gets an entry, empty when nothing matches', () => {
  const r = matchCandidates([], truth, 10);
  assert.deepEqual(r.byTruth, { D01: [], D02: [] });
});
