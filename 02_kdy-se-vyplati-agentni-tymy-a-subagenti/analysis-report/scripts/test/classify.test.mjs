import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyRun } from '../lib/session.mjs';

const usage = { input_tokens: 10, output_tokens: 5, cache_creation_input_tokens: 0, cache_read_input_tokens: 100 };
const limit = "You've hit your monthly spend limit · raise it at https://claude.ai/settings/usage · your 5-hour limit resets 11:10pm";

test('a finished run that used the model is valid', () => {
  assert.equal(classifyRun({ result: 'I wrote findings.json and REPORT.md.', usage }, '0').valid, true);
});

test('a headless account error is invalid', () => {
  const v = classifyRun({ is_error: true, result: limit, usage }, '1');
  assert.equal(v.valid, false);
  assert.match(v.reason, /spend limit/);
});

test('an interactive run cut off by the spend limit is invalid although is_error is false and the model was used', () => {
  const v = classifyRun({ is_error: false, interactive: true, subtype: 'success', result: limit, usage }, '0');
  assert.equal(v.valid, false);
  assert.match(v.reason, /spend limit/);
});

test('words like "limitations" in a normal result do not make a run invalid', () => {
  assert.equal(classifyRun({ result: 'Limitations: the time limit was not reached; rate limiting is discussed in F3.', usage }, '0').valid, true);
});

test('a login error without model use is invalid', () => {
  assert.equal(classifyRun({ is_error: true, result: 'Please run /login to authenticate', usage: null }, '1').valid, false);
});
