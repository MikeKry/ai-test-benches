import { test } from 'node:test';
import assert from 'node:assert/strict';
import { failedTests, testCount } from '../lib/xunit.mjs';

const xml = `<assemblies><assembly><collection>
<test name="A.Pass" type="A" method="Pass" time="0.1" result="Pass" />
<test name="A.Fail" type="A" method="Fail" time="0.1" result="Fail"><failure /></test>
<test result="Fail" name="B.Fail2" />
</collection></assembly></assemblies>`;

test('lists failed tests regardless of attribute order', () => {
  assert.deepEqual(failedTests(xml), ['A.Fail', 'B.Fail2']);
});

test('counts all tests', () => {
  assert.equal(testCount(xml), 3);
});
