import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveSessionId } from '../lib/session.mjs';

test('resolveSessionId prefers the session result', () => {
  assert.equal(resolveSessionId({ session_id: 'a' }, { session_id: 'b' }), 'a');
});

test('resolveSessionId falls back to metrics.env when the run printed no result', () => {
  assert.equal(resolveSessionId({}, { session_id: 'b' }), 'b');
  assert.equal(resolveSessionId(undefined, { session_id: 'b' }), 'b');
});

test('resolveSessionId returns an empty string when neither has an id', () => {
  assert.equal(resolveSessionId({}, {}), '');
  assert.equal(resolveSessionId({}, undefined), '');
});
