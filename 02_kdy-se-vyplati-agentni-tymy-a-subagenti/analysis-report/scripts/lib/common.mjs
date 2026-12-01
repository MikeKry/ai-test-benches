// Shared helpers for the Node scripts (aggregate, score-report).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Parses `KEY=VALUE` lines; blank lines and `#` comments are ignored, surrounding quotes stripped. */
export function parseKeyValues(text) {
  const entries = [];
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    const eq = trimmed.indexOf('=');
    if (!trimmed || trimmed.startsWith('#') || eq < 1) continue;
    const value = trimmed.slice(eq + 1).replace(/^(["'])(.*)\1$/, '$2');
    entries.push([trimmed.slice(0, eq).trim(), value]);
  }
  return Object.fromEntries(entries);
}

export function readKeyValues(file) {
  return existsSync(file) ? parseKeyValues(readFileSync(file, 'utf8')) : {};
}

/** Rewrites a KEY=VALUE file: existing keys are replaced in place, new keys appended; creates the file if missing. */
export function setKeyValues(file, values) {
  const lines = existsSync(file) ? readFileSync(file, 'utf8').split(/\r?\n/) : [];
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  const pending = new Map(Object.entries(values));
  const next = lines.map((line) => {
    const eq = line.indexOf('=');
    const key = eq > 0 && !line.trim().startsWith('#') ? line.slice(0, eq).trim() : null;
    if (key !== null && pending.has(key)) {
      const v = pending.get(key);
      pending.delete(key);
      return `${key}=${v}`;
    }
    return line;
  });
  for (const [k, v] of pending) next.push(`${k}=${v}`);
  writeFileSync(file, next.join('\n') + '\n');
}

/** Returns the parsed JSON file, or null when it is missing or invalid. */
export function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

export function fail(message, code = 1) {
  console.error(`ERROR: ${message}`);
  process.exit(code);
}
