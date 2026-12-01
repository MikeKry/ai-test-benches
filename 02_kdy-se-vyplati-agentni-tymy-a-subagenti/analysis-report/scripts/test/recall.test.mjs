import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHeader, parseJudgments, recallByRun, validateJudgments } from '../recall.mjs';

const truth = [
  { id: 'D01', kind: 'seeded' }, { id: 'D02', kind: 'seeded' }, { id: 'D09', kind: 'decoy' },
];
const csv = 'run,truth_id,found,finding_id,note\nmega_1,D01,1,F3,ok, with comma\nmega_1,D02,0,,\nmega_1,D09,1,F7,flagged decoy\n';
const header = 'run,truth_id,found,finding_id,note';
const complete = (run) => `${run},D01,1,F1,\n${run},D02,0,,\n${run},D09,0,,\n`;
const problems = (text) => {
  const rows = parseJudgments(text);
  return validateJudgments(rows, truth, parseHeader(text));
};

test('parses the CSV, keeping commas in the note', () => {
  const rows = parseJudgments(csv);
  assert.equal(rows.length, 3);
  assert.equal(rows[0].note, 'ok, with comma');
});

test('computes seeded recall and decoy hits per run', () => {
  assert.deepEqual(recallByRun(parseJudgments(csv), truth), { mega_1: { seededFound: 1, seededTotal: 2, recall: 0.5, decoyHits: 1 } });
});

test('a valid CSV has no problems, also with BOM, CRLF, whitespace and quoted ids', () => {
  assert.deepEqual(problems(`${header}\n${complete('a')}`), []);
  assert.deepEqual(problems(`﻿${header}\r\na,"D01", 1 ,F1,\r\na,D02,0,,\r\na,D09,0,,\r\n`), []);
});

test('rejects a wrong header', () => {
  assert.match(problems(`run,truth,found,finding_id,note\n${complete('a')}`).join(), /header/);
});

test('rejects found values other than 0 or 1', () => {
  assert.match(problems(`${header}\na,D01,yes,F1,\na,D02,0,,\na,D09,0,,\n`).join(), /found.*yes/);
});

test('rejects unknown truth ids', () => {
  assert.match(problems(`${header}\n${complete('a')}a,D77,0,,\n`).join(), /unknown truth_id.*D77/);
});

test('rejects duplicate run and truth_id rows', () => {
  assert.match(problems(`${header}\n${complete('a')}a,D01,0,,\n`).join(), /duplicate.*a.*D01/);
});

test('rejects a run that lacks a row for a truth id', () => {
  assert.match(problems(`${header}\n${complete('a')}b,D01,1,,\nb,D02,0,,\n`).join(), /run b.*missing.*D09/);
});

test('a trimmed found value counts as found', () => {
  assert.equal(parseJudgments(`${header}\na,D01, 1 ,F1,\n`)[0].found, true);
});
