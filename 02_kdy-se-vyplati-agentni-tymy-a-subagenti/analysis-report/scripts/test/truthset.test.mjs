import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { loadTruth, mergeTruth, truthHash } from '../lib/truthset.mjs';

const validItem = {
  id: 'D01', kind: 'seeded', area: 'performance', difficulty: 'easy', severity: 'medium',
  file: 'src/A/B.cs', lines: [2, 3], anchor: 'GetAsync', patch: null, mechanism: 'm', foundCriterion: 'c',
};

function truthRoot(items) {
  const root = mkdtempSync(join(tmpdir(), 'v4-truthroot-'));
  mkdirSync(join(root, 'groundtruth', 'x'), { recursive: true });
  writeFileSync(join(root, 'groundtruth', 'x', 'bugs.json'), JSON.stringify(items));
  return root;
}

test('loadTruth validates the merged truth and throws on problems', () => {
  assert.deepEqual(loadTruth('x', { root: truthRoot([validItem]) }).map((t) => t.id), ['D01']);
  assert.throws(() => loadTruth('x', { root: truthRoot([validItem, { ...validItem, lines: [5, 4] }]) }), /invalid truth.*D01: duplicate id.*invalid lines/s);
});

test('truthHash is a sha256 over the merged truth and changes with any field', () => {
  const h = truthHash([validItem]);
  assert.match(h, /^[0-9a-f]{64}$/);
  assert.equal(truthHash([{ ...validItem }]), h);
  assert.notEqual(truthHash([{ ...validItem, foundCriterion: 'c2' }]), h);
});

const seeded = [{ id: 'T01', kind: 'seeded' }];

test('without a hidden file the truth is unchanged', () => {
  assert.deepEqual(mergeTruth(seeded, null), seeded);
});

test('hidden items are appended and must all be kind hidden with H ids', () => {
  const dir = mkdtempSync(join(tmpdir(), 'v4-hidden-'));
  const file = join(dir, 'hidden.json');
  writeFileSync(file, JSON.stringify([{ id: 'H01', kind: 'hidden' }]));
  assert.deepEqual(mergeTruth(seeded, file).map((t) => t.id), ['T01', 'H01']);
  writeFileSync(file, JSON.stringify([{ id: 'T99', kind: 'seeded' }]));
  assert.throws(() => mergeTruth(seeded, file), /hidden truth: T99 must have kind "hidden" and an id starting with H/);
});

test('an id clash between hidden and seeded truth is an error', () => {
  const dir = mkdtempSync(join(tmpdir(), 'v4-hidden-'));
  const file = join(dir, 'hidden.json');
  writeFileSync(file, JSON.stringify([{ id: 'H01', kind: 'hidden' }]));
  assert.throws(() => mergeTruth([{ id: 'H01', kind: 'seeded' }], file), /duplicate id H01/);
});
