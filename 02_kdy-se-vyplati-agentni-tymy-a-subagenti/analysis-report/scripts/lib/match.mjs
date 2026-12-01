// Candidate matching: a finding is a candidate for a ground truth item when it is in the same file
// and its line range, widened by `window` lines on both sides, overlaps the item's lines.
// Whether a candidate really names the bug is decided afterwards (judge or human), not here.
import { normalizePath } from './findings.mjs';

const overlaps = (a1, a2, b1, b2) => a1 <= b2 && b1 <= a2;

/** A finding's range is capped at this many lines past its start, so a huge range cannot match everything. */
export const MAX_SPAN = 50;

// A truth item may list altLocations ({file, lines}) where a correct finding could plausibly point
// instead (e.g. the other end of a cross-file data flow).
const locations = (t) => [{ file: t.file, lines: t.lines }, ...(Array.isArray(t.altLocations) ? t.altLocations : [])];

const near = (f, loc, window) =>
  f.file.toLowerCase() === normalizePath(loc.file).toLowerCase() &&
  overlaps(f.line - window, Math.min(f.endLine, f.line + MAX_SPAN) + window, loc.lines[0], loc.lines[1]);

export function matchCandidates(findings, truth, window = 10) {
  const byTruth = {};
  const matched = new Set();
  for (const t of truth) {
    byTruth[t.id] = findings.filter((f) => locations(t).some((loc) => near(f, loc, window))).map((f) => f.id);
    for (const id of byTruth[t.id]) matched.add(id);
  }
  return { byTruth, unmatched: findings.filter((f) => !matched.has(f.id)).map((f) => f.id) };
}
