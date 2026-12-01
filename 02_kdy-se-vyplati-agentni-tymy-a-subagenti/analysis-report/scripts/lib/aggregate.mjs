// Metrics per run and per mode, and the notable-difference rule. Pure functions except loadRuns.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { readJson, readKeyValues } from './common.mjs';
import { AREAS } from './areas.mjs';
import { readSession, readTokens } from './session.mjs';
import { truthHash } from './truthset.mjs';

export const DIFFICULTIES = ['easy', 'medium', 'hard'];
export const SEVERITY_ORDER = ['low', 'medium', 'high', 'critical'];
export const MODE_ORDER = ['baseline', 'mega', 'skills', 'subagents', 'team'];

/** Mode of a run directory name: team_3 -> team. */
export const modeOf = (run) => run.replace(/_\d+$/, '');

const ratio = (num, den) => (den > 0 ? num / den : null);
const byId = (a, b) => Number(a.slice(1)) - Number(b.slice(1));

/** Share of the items of `ids` that were found (null when there are none). */
function recallOver(ids, items) {
  return ratio(ids.filter((id) => items[id]?.found === true).length, ids.length);
}

/**
 * Metrics of one run.
 * truth: [{id, kind, area, difficulty, severity, crossArea}]; judgment: judgments.runs[run];
 * findings: findings.normalized.json; env: metrics.env as an object; session: the claude result object;
 * report: report/judged.json runs[run] ({ scores, overall }) or null when the reports were not judged.
 * Metrics with nothing to measure are null (reported n/a).
 */
export function runMetrics({ truth, judgment, findings = [], env = {}, session = {}, report = null }) {
  const items = judgment.items ?? {};
  const seeded = truth.filter((t) => t.kind === 'seeded');
  const ids = (list) => list.map((t) => t.id);
  const m = {};

  m.recall_seeded = recallOver(ids(seeded), items);
  for (const area of AREAS) m[`recall_area_${area}`] = recallOver(ids(seeded.filter((t) => t.area === area)), items);
  for (const d of DIFFICULTIES) m[`recall_diff_${d}`] = recallOver(ids(seeded.filter((t) => t.difficulty === d)), items);
  m.recall_crossArea = recallOver(ids(seeded.filter((t) => t.crossArea === true)), items);
  m.recall_historical = recallOver(ids(truth.filter((t) => t.kind === 'historical')), items);
  m.recall_hidden = recallOver(ids(truth.filter((t) => t.kind === 'hidden')), items);

  m.decoy_hits = truth.filter((t) => t.kind === 'decoy' && items[t.id]?.fellForDecoy === true).length;

  // Precision: (satisfying + valid rate of the sample x pool size) / all findings. The pool is every finding that
  // satisfies no truth item and is no decoy hit; decoy hits count as invalid; disputed sample findings count half.
  const adj = judgment.adjudication ?? { poolSize: 0, sampleSize: 0, findings: [] };
  const poolSize = adj.poolSize ?? 0;
  const sampleSize = adj.sampleSize ?? 0;
  const matched = (judgment.satisfying ?? []).length;
  const total = judgment.findingsTotal ?? findings.length;
  const sampleScore = (adj.findings ?? []).reduce((s, f) => s + (f.verdict === 'valid' ? 1 : f.verdict === 'disputed' ? 0.5 : 0), 0);
  const scale = poolSize === 0 ? 0 : sampleSize > 0 ? poolSize / sampleSize : null;
  m.precision = total > 0 && scale !== null ? (matched + sampleScore * scale) / total : null;
  m.precision_pool = poolSize;
  m.precision_sample = sampleSize;

  // Severity: the first satisfying finding of each found (non-decoy) item against the truth severity.
  const severityOf = new Map(findings.map((f) => [f.id, f.severity]));
  let judged = 0;
  let ok = 0;
  for (const t of truth) {
    if (t.kind === 'decoy') continue;
    const first = [...(items[t.id]?.findings ?? [])].sort(byId)[0];
    if (!items[t.id]?.found || first === undefined) continue;
    const got = SEVERITY_ORDER.indexOf(severityOf.get(first));
    const want = SEVERITY_ORDER.indexOf(t.severity);
    if (got < 0 || want < 0) continue;
    judged++;
    if (Math.abs(got - want) <= 1) ok++;
  }
  m.severity_ok = ratio(ok, judged);

  // Duplicates per 100 findings: satisfying findings beyond the first of an item, plus the duplicate pairs of the
  // sample (a mutual duplicateOf pair once) scaled by pool size / sample size.
  let dups = 0;
  for (const t of truth) if (t.kind !== 'decoy') dups += Math.max(0, (items[t.id]?.findings ?? []).length - 1);
  const pairs = new Set((adj.findings ?? []).filter((f) => f.duplicateOf).map((f) => [f.id, f.duplicateOf].sort().join('|')));
  dups += pairs.size * (scale ?? 0);
  m.duplicates = total > 0 ? (dups * 100) / total : null;

  const tokens = readTokens(session);
  m.cost_usd = session.total_cost_usd ?? null;
  m.duration_s = env.duration_s !== undefined && env.duration_s !== '' ? Number(env.duration_s) : null;
  m.tokens_input = tokens?.input ?? null;
  m.tokens_cache_write = tokens?.cacheCreate ?? null;
  m.tokens_cache_read = tokens?.cacheRead ?? null;
  m.tokens_output = tokens?.output ?? null;
  m.findings_total = total;
  // Report quality: the judge's 1-5 scores of REPORT.md (judge-report.md); overall = mean of the criteria.
  m.report_quality = report ? report.overall : null;
  for (const [c, s] of Object.entries(report?.scores ?? {})) m[`report_${c}`] = s;
  m.skills_loaded = modeOf(env.mode ?? '') === 'skills'
    ? (env.skills_loaded ?? '').split(/[,\s]+/).filter(Boolean).length
    : null;
  return m;
}

/** { mean, sd, n } over the non-null values; sd is the sample sd, null for n < 2 (undefined). */
export function stats(values) {
  const xs = values.filter((v) => typeof v === 'number' && Number.isFinite(v));
  if (xs.length === 0) return { mean: null, sd: null, n: 0 };
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  const sd = xs.length < 2 ? null : Math.sqrt(xs.reduce((s, x) => s + (x - mean) ** 2, 0) / (xs.length - 1));
  return { mean, sd, n: xs.length };
}

/** { mode: { runs: [names], metrics: { name: {mean, sd, n} }, efficiency } } from { run: metrics }. */
export function aggregateModes(perRun) {
  const modes = {};
  for (const run of Object.keys(perRun).sort()) (modes[modeOf(run)] ??= []).push(run);
  const out = {};
  for (const [mode, runs] of Object.entries(modes)) {
    const names = Object.keys(perRun[runs[0]]);
    const metrics = Object.fromEntries(names.map((k) => [k, stats(runs.map((r) => perRun[r][k]))]));
    const recall = metrics.recall_seeded.mean;
    const cost = metrics.cost_usd.mean;
    const hours = metrics.duration_s.mean === null ? null : metrics.duration_s.mean / 3600;
    out[mode] = {
      runs,
      metrics,
      efficiency: {
        recallPerDollar: recall !== null && cost ? recall / cost : null,
        recallPerHour: recall !== null && hours ? recall / hours : null,
      },
    };
  }
  return out;
}

/**
 * The notable rule between two modes on one metric. a, b: {mean, sd, n}.
 * Notable only if |mean a - mean b| exceeds the larger sd and, when areas = {a: {area: mean}, b: {...}} is
 * given (recall metrics), the difference points the same way in at least 3 of the 5 areas.
 * With fewer than two runs in either mode the sd is undefined and the rule is not applicable.
 */
export function compareMetric(a, b, { areas = null } = {}) {
  if (a.mean === null || b.mean === null) return { verdict: 'not applicable', reason: 'no data in one of the modes', diff: null, threshold: null };
  const diff = a.mean - b.mean;
  if (a.sd === null || b.sd === null) {
    return { verdict: 'not applicable', reason: 'sd undefined (fewer than 2 runs in a mode)', diff, threshold: null };
  }
  const threshold = Math.max(a.sd, b.sd);
  const higher = diff > 0 ? 'a' : diff < 0 ? 'b' : null;
  if (!(Math.abs(diff) > threshold)) {
    return { verdict: 'no clear difference', reason: `|diff| ${Math.abs(diff).toFixed(3)} does not exceed the larger sd ${threshold.toFixed(3)}`, diff, threshold, higher };
  }
  if (areas) {
    const agree = AREAS.filter((area) => {
      const x = areas.a?.[area];
      const y = areas.b?.[area];
      return typeof x === 'number' && typeof y === 'number' && Math.sign(x - y) === Math.sign(diff);
    });
    if (agree.length < 3) {
      return { verdict: 'no clear difference', reason: `same direction in only ${agree.length} of ${AREAS.length} areas (need 3)`, diff, threshold, higher, areasAgreeing: agree };
    }
    return { verdict: 'notable', reason: `|diff| exceeds the larger sd; same direction in ${agree.length} of ${AREAS.length} areas`, diff, threshold, higher, areasAgreeing: agree };
  }
  return { verdict: 'notable', reason: `|diff| ${Math.abs(diff).toFixed(3)} exceeds the larger sd ${threshold.toFixed(3)}`, diff, threshold, higher };
}

/** Metrics the notable rule is reported for. Only recall_seeded also needs the 3-of-5 area direction. */
export const COMPARED = [
  'recall_seeded', 'recall_crossArea', 'recall_diff_easy', 'recall_diff_medium', 'recall_diff_hard', 'recall_historical', 'recall_hidden',
  'precision', 'severity_ok', 'decoy_hits', 'duplicates', 'report_quality', 'cost_usd', 'duration_s',
];

const areaMeans = (metrics) => Object.fromEntries(AREAS.map((x) => [x, metrics[`recall_area_${x}`]?.mean ?? null]));

export function compareModes(modes) {
  const names = Object.keys(modes).sort((x, y) => (MODE_ORDER.indexOf(x) + 1 || 99) - (MODE_ORDER.indexOf(y) + 1 || 99));
  const out = [];
  for (let i = 0; i < names.length; i++) {
    for (let j = i + 1; j < names.length; j++) {
      const A = modes[names[i]];
      const B = modes[names[j]];
      for (const metric of COMPARED) {
        const areas = metric === 'recall_seeded' ? { a: areaMeans(A.metrics), b: areaMeans(B.metrics) } : null;
        out.push({ a: names[i], b: names[j], metric, ...compareMetric(A.metrics[metric], B.metrics[metric], { areas }) });
      }
    }
  }
  return out;
}

/** The pre-registered hypotheses (prereg/rubric.md): group a vs group b of modes on each metric. */
export const HYPOTHESES = [
  { id: 'H1', a: ['mega', 'skills', 'subagents', 'team'], b: ['baseline'], metrics: ['recall_seeded'] },
  { id: 'H2', a: ['mega'], b: ['skills'], metrics: ['cost_usd', 'recall_seeded'] },
  { id: 'H3', a: ['subagents', 'team'], b: ['mega', 'skills'], metrics: ['recall_seeded', 'recall_diff_hard'] },
  { id: 'H4', a: ['team'], b: ['subagents'], metrics: ['duplicates', 'recall_crossArea'] },
  { id: 'H5', a: ['subagents', 'team'], b: ['mega', 'skills'], metrics: ['report_quality'] },
];

/** Mean / sd of a metric over the pooled runs of a group of modes. */
function groupStats(perRun, runs) {
  const metric = (k) => stats(runs.map((r) => perRun[r][k]));
  return { metric, areas: Object.fromEntries(AREAS.map((x) => [x, metric(`recall_area_${x}`).mean])) };
}

/** Every hypothesis comparison with the notable rule over the pooled runs of each group. */
export function compareHypotheses(perRun, hypotheses = HYPOTHESES) {
  const runsOf = (modes) => Object.keys(perRun).filter((r) => modes.includes(modeOf(r))).sort();
  const out = [];
  for (const h of hypotheses) {
    const runsA = runsOf(h.a);
    const runsB = runsOf(h.b);
    const A = groupStats(perRun, runsA);
    const B = groupStats(perRun, runsB);
    for (const metric of h.metrics) {
      const areas = metric === 'recall_seeded' ? { a: A.areas, b: B.areas } : null;
      out.push({ hypothesis: h.id, a: h.a.join('+'), b: h.b.join('+'), runsA, runsB, metric, ...compareMetric(A.metric(metric), B.metric(metric), { areas }) });
    }
  }
  return out;
}

/** Throws unless the judgments were made for this truth (hash) and every run has exactly the truth item ids. */
export function checkTruthConsistency(judgments, truth) {
  if (judgments.truthHash !== truthHash(truth)) {
    throw new Error('the truth changed since the judgments were collected (truthHash differs); re-run packets, judge and collect');
  }
  const want = truth.map((t) => t.id).sort();
  for (const [run, j] of Object.entries(judgments.runs ?? {})) {
    const have = Object.keys(j.items ?? {}).sort();
    if (JSON.stringify(have) !== JSON.stringify(want)) throw new Error(`${run}: item ids (${have.join(', ')}) differ from the truth ids (${want.join(', ')})`);
  }
}

/** Reads the run directories named in judgments.runs. */
export function loadRuns({ judgments, resultsDir, truth, reports = null }) {
  const perRun = {};
  for (const [run, judgment] of Object.entries(judgments.runs)) {
    const dir = join(resultsDir, run);
    if (!existsSync(dir)) throw new Error(`no run directory ${dir}`);
    const env = readKeyValues(join(dir, 'metrics.env'));
    perRun[run] = runMetrics({
      truth,
      judgment,
      findings: readJson(join(dir, 'findings.normalized.json')) ?? [],
      env: { ...env, mode: env.mode ?? modeOf(run) },
      session: readSession(join(dir, 'session.json')),
      report: reports?.runs?.[run] ?? null,
    });
  }
  return perRun;
}

const fmt = (v, digits = 2) => (v === null || v === undefined ? 'n/a' : Number(v).toFixed(digits));
const pct = (v) => (v === null || v === undefined ? 'n/a' : `${(v * 100).toFixed(0)}%`);
const cell = (s, f) => (s.mean === null ? 'n/a' : s.sd === null ? `${f(s.mean)} (n=${s.n}, sd undefined)` : `${f(s.mean)} ± ${f(s.sd)}`);

/** The summary.md text. */
export function renderSummary({ set, modes, comparisons, hypotheses = [], perRun = {}, judge = null }) {
  const names = Object.keys(modes).sort((x, y) => (MODE_ORDER.indexOf(x) + 1 || 99) - (MODE_ORDER.indexOf(y) + 1 || 99));
  const table = (title, rows) => {
    const head = `| Metric | ${names.join(' | ')} |\n|---|${names.map(() => '---').join('|')}|`;
    const body = rows.map(([label, key, f]) => `| ${label} | ${names.map((n) => cell(modes[n].metrics[key], f)).join(' | ')} |`);
    return `## ${title}\n\n${head}\n${body.join('\n')}\n`;
  };
  const out = [`# Summary of set ${set}\n`, `Runs per mode: ${names.map((n) => `${n} ${modes[n].runs.length}`).join(', ')}. Values are mean ± sd over the runs; n/a means the set has nothing to measure.\n`];
  out.push(table('Quality', [
    ['recall_seeded (primary)', 'recall_seeded', pct],
    ['recall_crossArea', 'recall_crossArea', pct],
    ['recall_historical', 'recall_historical', pct],
    ['recall_hidden', 'recall_hidden', pct],
    ['decoy_hits', 'decoy_hits', (v) => fmt(v, 1)],
    ['precision', 'precision', pct],
    ['severity_ok', 'severity_ok', pct],
    ['duplicates per 100 findings', 'duplicates', (v) => fmt(v, 1)],
    ['findings total', 'findings_total', (v) => fmt(v, 1)],
  ]));
  const pools = Object.keys(perRun).sort().map((r) => `${r}: pool ${perRun[r].precision_pool}, sample ${perRun[r].precision_sample}`).join('; ');
  out.push(`Precision = (satisfying findings + valid rate of the adjudication sample × pool size) / all findings. The pool is every finding that satisfies no truth item and is no decoy hit; decoy hits count as invalid; disputed sample findings count half. Pool and sample size per run: ${pools || 'n/a'}.\n`);
  const criteria = [...new Set(Object.values(perRun).flatMap((m) => Object.keys(m).filter((k) => k.startsWith('report_') && k !== 'report_quality')))];
  out.push(table('Report quality (judge, 1-5)', [['overall (mean of the criteria)', 'report_quality', (v) => fmt(v, 2)], ...criteria.map((k) => [k.slice(7), k, (v) => fmt(v, 2)])]));
  out.push(table('Recall by area (seeded)', AREAS.map((a) => [a, `recall_area_${a}`, pct])));
  out.push(table('Recall by difficulty (seeded)', DIFFICULTIES.map((d) => [d, `recall_diff_${d}`, pct])));
  out.push(table('Cost, time, tokens', [
    ['cost (USD)', 'cost_usd', (v) => fmt(v, 2)],
    ['time (s)', 'duration_s', (v) => fmt(v, 0)],
    ['tokens input', 'tokens_input', (v) => fmt(v, 0)],
    ['tokens cache write', 'tokens_cache_write', (v) => fmt(v, 0)],
    ['tokens cache read', 'tokens_cache_read', (v) => fmt(v, 0)],
    ['tokens output', 'tokens_output', (v) => fmt(v, 0)],
    ['skills loaded (skills mode)', 'skills_loaded', (v) => fmt(v, 1)],
  ]));
  out.push(`## Efficiency\n\n| | ${names.join(' | ')} |\n|---|${names.map(() => '---').join('|')}|\n| recall per dollar | ${names.map((n) => fmt(modes[n].efficiency.recallPerDollar, 3)).join(' | ')} |\n| recall per hour | ${names.map((n) => fmt(modes[n].efficiency.recallPerHour, 3)).join(' | ')} |\n`);
  const rows = comparisons.map((c) => `| ${c.a} vs ${c.b} | ${c.metric} | ${c.diff === null ? 'n/a' : fmt(c.diff, 3)} | ${c.threshold === null ? 'n/a' : fmt(c.threshold, 3)} | ${c.verdict} (${c.reason}) |`);
  const na = comparisons.length > 0 && comparisons.every((c) => c.verdict === 'not applicable');
  out.push(`## Notable differences\n\nRule: the difference of the means must exceed the larger of the two sds and, for recall, point the same way in at least 3 of the 5 areas.${na ? ' With one run per mode the sd is undefined, so the rule is not applicable to any comparison here.' : ''}\n`);
  out.push(`| Modes | Metric | Diff of means | Larger sd | Verdict |\n|---|---|---|---|---|\n${rows.join('\n')}\n`);
  if (hypotheses.length) {
    const hrows = hypotheses.map((h) => `| ${h.hypothesis} | ${h.a} (${h.runsA.length} runs) vs ${h.b} (${h.runsB.length} runs) | ${h.metric} | ${h.diff === null ? 'n/a' : fmt(h.diff, 3)} | ${h.threshold === null ? 'n/a' : fmt(h.threshold, 3)} | ${h.verdict} (${h.reason}) |`);
    out.push(`## Hypotheses\n\nEach group pools the runs of its modes. The notable rule applies as above (the area condition only for recall_seeded). Diff = group a minus group b.\n`);
    out.push(`| Hypothesis | Groups | Metric | Diff of means | Larger sd | Verdict |\n|---|---|---|---|---|---|\n${hrows.join('\n')}\n`);
  }
  if (judge) {
    const extra = judge.failedSessions ? ` (incl. ${judge.failedSessions} failed sessions, $${judge.failedCostUsd})` : '';
    const superseded = judge.supersededCostUsd ? `; superseded sessions of earlier packet versions $${judge.supersededCostUsd}` : '';
    out.push(`Judge: ${judge.model}, ${judge.sessions} sessions, $${judge.costUsd}${extra}, ${judge.durationS}s${superseded}.\n`);
  }
  return out.join('\n');
}
