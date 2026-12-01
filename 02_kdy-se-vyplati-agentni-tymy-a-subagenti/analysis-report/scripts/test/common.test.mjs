import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseKeyValues, setKeyValues } from '../lib/common.mjs';

const tmp = () => join(mkdtempSync(join(tmpdir(), 'v4-kv-')), 'metrics.env');

test('setKeyValues creates a missing file', () => {
  const f = tmp();
  setKeyValues(f, { a: 1, b: 'x' });
  assert.deepEqual(parseKeyValues(readFileSync(f, 'utf8')), { a: '1', b: 'x' });
});

test('setKeyValues replaces existing keys, appends new ones and keeps the rest', () => {
  const f = tmp();
  writeFileSync(f, '# comment\nleak=3\nkeep=yes\n');
  setKeyValues(f, { leak: 0, fresh: 'new' });
  setKeyValues(f, { leak: 0, fresh: 'newer' });
  const text = readFileSync(f, 'utf8');
  assert.equal(text, '# comment\nleak=0\nkeep=yes\nfresh=newer\n');
});

test('setKeyValues handles a file without trailing newline and CRLF', () => {
  const f = tmp();
  writeFileSync(f, 'a=1\r\nb=2');
  setKeyValues(f, { b: 3, c: 4 });
  assert.deepEqual(parseKeyValues(readFileSync(f, 'utf8')), { a: '1', b: '3', c: '4' });
});
