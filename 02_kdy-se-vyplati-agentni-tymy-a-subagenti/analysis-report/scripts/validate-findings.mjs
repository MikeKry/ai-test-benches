#!/usr/bin/env node
// Usage: node scripts/validate-findings.mjs <run-dir>
// Reads <run-dir>/findings.json, writes findings.normalized.json and validation.json, upserts
// findings_status (ok | deviation | missing | unparseable) and findings_count to metrics.env.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fail, setKeyValues } from './lib/common.mjs';
import { parseFindingsText, validateFindings } from './lib/findings.mjs';

const out = process.argv[2];
if (!out) fail('usage: validate-findings.mjs <run-dir>', 2);
if (!existsSync(out)) fail(`run directory not found: ${out}`);
const metrics = join(out, 'metrics.env');
const finish = (report, findings = []) => {
  writeFileSync(join(out, 'validation.json'), JSON.stringify(report, null, 2));
  writeFileSync(join(out, 'findings.normalized.json'), JSON.stringify(findings, null, 2));
  setKeyValues(metrics, { findings_status: report.status, findings_count: findings.length });
  console.log(`findings: ${report.status}, ${findings.length} valid`);
};

const file = join(out, 'findings.json');
if (!existsSync(file)) {
  finish({ status: 'missing' });
} else {
  const parsed = parseFindingsText(readFileSync(file, 'utf8'));
  if (parsed.data === null) {
    finish({ status: 'unparseable', error: parsed.error });
  } else {
    const { findings, errors, topLevelArray, coerced } = validateFindings(parsed.data);
    const status = parsed.lenient || topLevelArray || errors.length > 0 || coerced.length > 0 ? 'deviation' : 'ok';
    finish({ status, lenient: parsed.lenient, topLevelArray, errors, coerced }, findings);
  }
}
