import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkAnchors, validateTruth } from '../lib/truth.mjs';

const item = {
  id: 'D01', kind: 'seeded', area: 'performance', difficulty: 'easy', severity: 'medium',
  file: 'src/A/B.cs', lines: [2, 3], anchor: 'GetAsync', patch: 'patches/D01.patch',
  mechanism: 'm', foundCriterion: 'c',
};
const decoy = { id: 'D09', kind: 'decoy', area: 'security', difficulty: null, severity: null,
  file: 'src/A/C.cs', lines: [1, 1], anchor: 'FromSql', patch: null, mechanism: 'parameterized' };

test('accepts a valid seeded item and a decoy', () => {
  assert.deepEqual(validateTruth([item, decoy]), []);
});

test('rejects duplicate ids, unknown kinds and bad line ranges', () => {
  const errors = validateTruth([item, { ...item, kind: 'planted', lines: [5, 4] }]);
  assert.ok(errors.some((e) => /D01: duplicate id/.test(e)));
  assert.ok(errors.some((e) => /D01: invalid kind/.test(e)));
  assert.ok(errors.some((e) => /D01: invalid lines/.test(e)));
});

test('requires difficulty, severity and foundCriterion for seeded items', () => {
  const errors = validateTruth([{ ...item, difficulty: null, severity: 'huge', foundCriterion: '' }]);
  assert.match(errors.join('\n'), /difficulty/);
  assert.match(errors.join('\n'), /severity/);
  assert.match(errors.join('\n'), /foundCriterion/);
});

test('rejects a non-array', () => {
  assert.deepEqual(validateTruth({}), ['ground truth must be an array']);
});

test('finds anchors inside the line range only', () => {
  const files = { 'src/A/B.cs': 'line1\r\nawait x.GetAsync();\r\nline3\r\n', 'src/A/C.cs': 'FromSql(x)' };
  const read = (f) => files[f] ?? null;
  assert.deepEqual(checkAnchors([item, decoy], read), []);
  assert.match(checkAnchors([{ ...item, lines: [3, 3] }], read)[0], /D01: anchor not found in lines 3-3/);
  assert.match(checkAnchors([{ ...item, file: 'src/X.cs' }], read)[0], /D01: file not found/);
});

test('reports a range past the end of the file and treats undefined as missing', () => {
  const files = { 'src/A/B.cs': 'line1\nGetAsync\nline3\n' };
  const read = (f) => files[f];
  assert.deepEqual(checkAnchors([{ ...item, lines: [2, 3] }], read), []);
  assert.deepEqual(checkAnchors([{ ...item, lines: [3, 3] }], read).filter((e) => /beyond/.test(e)), []);
  assert.deepEqual(checkAnchors([{ ...item, lines: [2, 9] }], read), [
    'D01: lines 2-9 beyond end of file (3 lines)',
  ]);
  assert.match(checkAnchors([{ ...item, file: 'src/X.cs' }], read)[0], /D01: file not found/);
});

test('crossArea must be a boolean when present', () => {
  assert.deepEqual(validateTruth([{ ...item, crossArea: true }]), []);
  assert.match(validateTruth([{ ...item, crossArea: 'yes' }]).join(), /invalid crossArea/);
});
