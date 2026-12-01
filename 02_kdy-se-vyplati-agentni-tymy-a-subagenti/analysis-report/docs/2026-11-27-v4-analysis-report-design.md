# Benchmark V4: code analysis and report generation (design)

Status: design approved 2026-11-27, not yet pre-registered. Written in English like the other benchmarks.

## 1. Purpose

V1 to V3 measured implementation work, where single session won and delegation cost about twice as much
(see `../orchardcore-backlog/results/REPORT.md`). V4 tests the hypothesis that delegation pays off on
read-heavy work whose outputs do not collide: analysing a code base for problems in five specialist areas
and writing a report.

A second question: **does one agent carrying all specialist knowledge in a large prompt do worse or cost
more than specialists who each carry only their own part?**

## 2. Specialist areas

1. **Security** (input flow, authorization, XSS in Liquid/Razor, deserialization, secrets)
2. **Performance** (N+1 queries over YesSql, sync-over-async, allocations in hot paths, missing caching)
3. **Code quality and maintainability** (duplication, dead code, unclear responsibilities)
4. **Async and concurrency correctness** (deadlocks, races, unawaited tasks, shared mutable state)
5. **Multi-tenancy and OrchardCore conventions** (tenant isolation, DI lifetimes, shell scope, feature dependencies)

Each area has a reference document `refs/<area>.md` of about 18k tokens (amended 2026-11-28, see below): checklist, OrchardCore and .NET
specific patterns, bad and good code examples, severity guidance. The text is identical in every mode that
uses it and is hashed in the pre-registration.

## 3. Modes

All modes get the same `task.md`: analyse modules X..Y for problems in the five areas, write
`findings.json` (fixed schema: file, line, area, severity, description, suggested fix) and `REPORT.md`.
No mode fixes code. Same model (Sonnet) everywhere, subagents and teammates pinned to Sonnet explicitly.

| # | Mode | Specialist knowledge | In context |
|---|---|---|---|
| 1 | baseline | one paragraph per area in `task.md` | n/a |
| 2 | mega-prompt | all five refs in `CLAUDE.md` (~90k tokens, measured) | every turn from the start |
| 3 | single + skills | five skills `.claude/skills/<area>/SKILL.md` with short descriptions | only when the agent loads them |
| 4 | subagents | five definitions `.claude/agents/<area>.md`, the ref is the subagent's system prompt | only in that specialist's context |
| 5 | agent team | the same five definitions as teammates, peer messaging | only in that specialist's context |

Fairness rules:

- In modes 4 and 5 the lead has no ref. It splits the work, merges and deduplicates findings, writes the report.
- Mode 2 uses `CLAUDE.md` because that is how guidelines reach agents in practice.
- Mode 3 cannot be forced to load skills. Whether and when it does is recorded from the transcript as a result.
- No mode is given a verification step. Precision is measured by scoring.
- Mode 5 runs as a real interactive agent team (`tools/interactive-run`); modes 1 to 4 run headless
  (`claude -p --model sonnet`). Headless never spawns teammates (finding of V3 amendment A2).

What the comparisons answer:

- 1 vs 2: does specialist knowledge help at all?
- 2 vs 3: all knowledge at once, or loaded on demand?
- 3 vs 4: on-demand loading in one context, or separate contexts?
- 4 vs 5: does peer communication add anything, especially for findings that span areas?

## 4. Ground truth

### Modules

- **Test set**: about 6 modules chosen so every area has natural ground (e.g. Users, OpenId, Media for
  security; Contents, Lists for performance; Tenants, Setup for multi-tenancy). The final list is fixed
  after measuring module size; target run length is tens of minutes, not hours.
- **Dev set**: 2 other modules, used only for calibration.

### Seeded bugs (test set: 25, 5 per area)

- Difficulty per area: 2 easy, 2 medium, 1 hard.
  - easy: local, visible in one place
  - medium: needs 2 to 3 files to see
  - hard: only visible through data flow across files or tenant/DI semantics
- Every seeded bug compiles, existing tests still pass, style matches the surrounding code.
- `ground-truth.md` (sealed) gives location, class, severity and the "found" criterion for each bug:
  what a finding must contain to count (the right file within ±N lines and the right mechanism named).

### Historical bugs (3 to 5)

Real OrchardCore fixes (GHSA advisories, performance PRs) reverted into the base. Reported separately,
because the model may remember them from training.

### User's hidden bugs (3 to 5)

Seeded by the user in a patch the designer (Claude) never sees. Applied by the snapshot script. Reported
separately. This is the strongest guard against bugs designed to be "findable by Claude".

### Decoys (about 8)

Code that looks suspicious but is correct (parameterized raw SQL, an intentional singleton, `.Result` on a
provably completed task). A finding on a decoy is a false positive with a known label.

### Dev set

8 seeded bugs and 2 decoys. Target recall of the best mode in calibration: 40 to 70 %. If it falls outside,
the difficulty of the test set bugs is adjusted before the pre-registration is frozen.

### Leak protection

- Each workspace is a fresh `git init` with a single commit, no upstream history.
- No markers in comments, normalized file timestamps.
- **Workspaces live outside the testbench tree** (e.g. `D:/bench-v4/workspaces/<run>`). In V3 they were
  inside `orchardcore-backlog/workspaces/`, and an agent could reach `prereg/` through `../`.
- Permission deny rules for reads outside the workspace, as a second layer.

## 5. Scoring

### Matching findings to ground truth

1. A script lists candidates: a finding in the same file within ±N lines of a bug.
2. A blind model judge (anonymized runs, mode hidden) decides whether the finding names the right mechanism.
3. A human checks a sample of about 10 % of matches and all disputed cases. Criteria are strict and fixed
   in advance, because the V3 judge was lenient.

### Primary outcome (pre-registered)

Recall on the 25 seeded bugs of the test set.

### Secondary outcomes

- Recall by area and by difficulty.
- Recall on historical bugs and on the user's hidden bugs, each reported separately.
- **Precision**: unmatched findings are split into decoy hits (known false positives) and the rest. The rest
  go through blind adjudication (valid / invalid / disputed), with a human check of a sample.
  Precision = (matched + new valid) / all findings.
- Severity calibration against the reference (agreement within one level).
- Duplicate rate: the same problem reported more than once.
- Report quality: blind rubric (actionable, prioritized, clear), human check of a sample.
- Cost and time from transcripts: dollars, tokens split into input, cache read, output; wall-clock time.
  For mode 3 also which skills were loaded and when.

### Hypotheses (pre-registered)

| | Hypothesis |
|---|---|
| H1 | Specialist knowledge raises recall: modes 2 to 5 vs 1. |
| H2 | Mega-prompt costs more per run than single + skills, at equal or lower recall. |
| H3 | Separate contexts (4, 5) reach higher recall than one context (2, 3), mainly on hard bugs. |
| H4 | The team has fewer duplicates than subagents and better findings that span areas. |

### Interpretation

3 runs per mode, so this is a pilot. Differences are reported as mean ± spread with a "notable" threshold as
in V3, without claims of statistical significance. Extending to 5 runs per mode only if the pilot shows a
difference worth confirming.

## 6. Harness

New folder `testbench/analysis-report/`, its own git repository like the other benchmarks. Scripts adapted
from V3 (`run.sh`, `aggregate.mjs`, `tools/interactive-run`).

- **`prep/build-snapshot.sh`**: check out the OrchardCore base commit (whole repository; the task limits the
  scope), apply the seeded, historical, decoy and user's hidden patches, check that affected projects build
  and their tests pass, `git init` with one commit, copy to the workspace outside the testbench tree.
- **`modes/<mode>/`**: files copied into the workspace per mode (`CLAUDE.md`, `.claude/skills/`,
  `.claude/agents/`). Baseline gets none of them, so no mode sees another mode's configuration.
- **Runs**: modes 1 to 4 headless, mode 5 interactive. Mode order rotated per round. Limit 2 h per run.
- **Output validation**: `findings.json` is checked against the schema. An invalid output is never repaired
  silently: the fallback (a lenient parser) is fixed in advance and every use is logged as a deviation.
- **Scoring**: `match.mjs` (candidates), prompts for the blind judge and adjudication, a phone-friendly page
  for the human check (worked well in V3), `aggregate.mjs`, `REPORT.md`.

## 7. Order of work

1. Choose the modules and measure their size.
2. Write the five refs (~18k tokens each).
3. Dev set: 8 seeded bugs, 2 decoys.
4. Calibration: 3 runs on the dev set (mega-prompt and subagents as the extremes, one team run to check the
   interactive harness). Adjust difficulty, estimate the cost of the main batch.
5. Test set: 25 seeded bugs, 3 to 5 historical, about 8 decoys, the user's hidden patch. User reviews the list
   (except their own hidden bugs).
6. Pre-registration: commit with `MANIFEST.sha256` over refs, prompts, ground truth, rubric and scripts.
7. 15 runs (5 modes × 3).
8. Scoring and report.

## 8. Open points

- How the user's hidden patch is kept from the designer until scoring: a local patch applied by script, or an
  encrypted file opened only at scoring time. To be decided before step 5.

## 9. Amendments before pre-registration

- **2026-11-28, reference size.** The refs were written to 52k-68k characters, assuming 4 characters per
  token. The mega probe measured 90,504 tokens for the 280,317-character `CLAUDE.md` (3.1 characters per
  token), so each ref is about 18k tokens and the mega-prompt about 90k, not 15k and 75k. Kept as is: the
  mega-prompt is still a realistic large `CLAUDE.md`, the five modes carry identical text, and the larger
  size only strengthens the large-prompt condition. `build-modes.mjs` now estimates with the measured ratio.
- **2026-11-28, specialist output.** Specialists return their findings to the lead as JSON (final reply or
  team message) instead of writing `findings/<area>.json`, because subagents can be refused writing report
  files. Agent definitions carry no tools allowlist, so teammates keep team messaging.
