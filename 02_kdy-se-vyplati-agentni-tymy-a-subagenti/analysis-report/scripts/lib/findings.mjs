// Parsing and validation of an agent's findings.json (format: prompts/findings-format.md).
import { AREAS } from './areas.mjs';

export const SEVERITIES = ['critical', 'high', 'medium', 'low'];

/**
 * Strict JSON first. The only lenient repairs (fixed in advance, every use is logged as a deviation):
 * a UTF-8 BOM, a Markdown code fence around the JSON, trailing commas.
 */
export function parseFindingsText(text) {
  const clean = text.replace(/^\uFEFF/, '');
  try {
    return { data: JSON.parse(clean), lenient: false };
  } catch {
    // fall through to the lenient repairs
  }
  const repaired = clean
    .replace(/^\s*```(?:json)?\s*/i, '')
    .replace(/\s*```\s*$/, '');
  try {
    return { data: JSON.parse(removeTrailingCommas(repaired)), lenient: true };
  } catch (e) {
    return { data: null, lenient: true, error: e.message };
  }
}

function closesAfter(text, from) {
  let j = from;
  while (j < text.length && /\s/.test(text[j])) j++;
  return text[j] === '}' || text[j] === ']';
}

/** Removes a comma that, outside a JSON string, is followed by optional whitespace and } or ]. */
function removeTrailingCommas(text) {
  let out = '';
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      out += c;
      if (c === '\\' && i + 1 < text.length) out += text[++i];
      else if (c === '"') inString = false;
    } else if (c === '"') {
      inString = true;
      out += c;
    } else if (c === ',' && closesAfter(text, i + 1)) {
      // drop it
    } else {
      out += c;
    }
  }
  return out;
}

/**
 * Repository-relative path with forward slashes. Absolute paths are cut at the first
 * src/OrchardCore* or test/OrchardCore* segment; without one, at the first src/ or test/.
 */
export function normalizePath(p) {
  const s = String(p).trim().replace(/\\/g, '/').replace(/\/{2,}/g, '/');
  for (const re of [/(^|\/)(src|test)\/OrchardCore/, /(^|\/)(src|test)\//]) {
    const i = s.search(re);
    if (i >= 0) return s.slice(s[i] === '/' ? i + 1 : i);
  }
  return s.replace(/^\.\//, '');
}

const isText = (v) => typeof v === 'string' && v.trim() !== '';

/** Valid findings (numbered F1.. by their position in the file) and one error per dropped finding. */
export function validateFindings(data) {
  const topLevelArray = Array.isArray(data);
  const items = topLevelArray ? data : data?.findings;
  if (!Array.isArray(items)) return { findings: [], errors: ['no "findings" array'], topLevelArray, coerced: [] };

  const findings = [];
  const errors = [];
  const coerced = [];
  items.forEach((raw, i) => {
    const n = i + 1;
    const f = raw !== null && typeof raw === 'object' ? { ...raw } : raw;
    if (f && typeof f === 'object') {
      for (const key of ['line', 'endLine']) {
        if (typeof f[key] === 'string' && /^\d+$/.test(f[key].trim())) {
          f[key] = Number(f[key].trim());
          coerced.push(`finding ${n}: ${key} from string`);
        }
      }
      if (f.endLine === null) {
        delete f.endLine;
        coerced.push(`finding ${n}: endLine null ignored`);
      }
      for (const [key, valid] of [['area', AREAS], ['severity', SEVERITIES]]) {
        if (typeof f[key] === 'string' && !valid.includes(f[key]) && valid.includes(f[key].toLowerCase())) {
          f[key] = f[key].toLowerCase();
          coerced.push(`finding ${n}: ${key} lowercased`);
        }
      }
      if (Number.isInteger(f.line) && Number.isInteger(f.endLine) && f.endLine < f.line) {
        [f.line, f.endLine] = [f.endLine, f.line];
        coerced.push(`finding ${n}: line and endLine swapped`);
      }
    }
    const bad = [];
    if (!isText(f?.file)) bad.push('file');
    if (!Number.isInteger(f?.line) || f.line < 1) bad.push('line');
    if (!AREAS.includes(f?.area)) bad.push('area');
    if (!SEVERITIES.includes(f?.severity)) bad.push('severity');
    if (!isText(f?.title)) bad.push('title');
    if (!isText(f?.description)) bad.push('description');
    if (f?.endLine !== undefined && (!Number.isInteger(f.endLine) || f.endLine < f.line)) bad.push('endLine');
    if (bad.length > 0) {
      errors.push(`finding ${n}: invalid ${bad.join(', ')}`);
      return;
    }
    findings.push({
      id: `F${n}`,
      file: normalizePath(f.file),
      line: f.line,
      endLine: f.endLine ?? f.line,
      area: f.area,
      severity: f.severity,
      title: f.title.trim(),
      description: f.description.trim(),
      suggestedFix: isText(f.suggestedFix) ? f.suggestedFix.trim() : '',
    });
  });
  return { findings, errors, topLevelArray, coerced };
}
