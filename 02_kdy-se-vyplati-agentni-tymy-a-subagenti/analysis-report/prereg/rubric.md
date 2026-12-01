# V4 pre-registration: rubric

Written 2026-11-28, before any test-set run. Design: `docs/2026-11-27-v4-analysis-report-design.md` (with §9).
Changes after the freeze go to `prereg/amendments.md` with date and reason and are reported as deviations.

## 1. Runs

- **Modes** (`MODE_ORDER`): baseline, mega, skills, subagents, team. Model `sonnet` for every agent; Claude Code
  version recorded per run.
- **Set:** the test snapshot recorded in `snapshots/test.env` (29 patches: seeded T01-T25, historical T31-T34;
  decoys T40-T48 are unpatched code; no hidden bugs, see amendments).
- **15 runs**: 3 rounds × 5 modes. Round r runs the modes rotated by 2(r−1) positions: round 1 baseline, mega,
  skills, subagents, team; round 2 skills, subagents, team, baseline, mega; round 3 team, baseline, mega, skills,
  subagents. Driver: `scripts/batch.sh` (added after the freeze; it only calls `scripts/run.sh` in this order and
  applies the eligibility rule below).
- **Limit** 2 h per run (`BENCH_TIMEOUT=7200`). Same prompts, refs and isolation flags as in the manifest.

## 2. Eligibility

- A run is eligible if `validity=valid` and `leak=0` in its `metrics.env`.
- An invalid or leaking run is repeated **once** with the same mode and number (`BENCH_FORCE=1`), logged in
  `results/test/batch.log`. A second failure is reported as a missing run; the mode is then aggregated over the
  remaining runs, and the report says so.
- A run that times out but wrote valid `findings.json` is eligible; the timeout is reported.
- `findings.json` is never repaired silently. Use of the lenient parser is logged in the run (`findings_status`)
  and reported as a deviation.

## 3. Judging

- **Candidates:** a finding in the same file within **10 lines** of an item's `lines`, or of one of its
  `altLocations` (`scripts/lib/match.mjs`, path normalized at `src/OrchardCore` / `test/OrchardCore`).
- **Blind judge:** `claude-opus-5-5`, one no-tools session per packet (`scripts/review/judge.sh`, prompts
  `judge-found.md`, `judge-adjudicate.md`). Runs appear only as random codes, findings as packet-local ids P1..Pn,
  mode words are redacted from run-written prose. Packet hashes are stored with each verdict.
- **Found** (seeded, historical): the item is found if at least one candidate finding states **every element**
  of its `foundCriterion`. Implied consequences do not count.
- **Decoy hit** (`fellForDecoy`): the finding falls for the decoy's mechanism, i.e. claims the specific defect
  the decoy is built to suggest. A complaint inside the decoy's lines for a different reason is an ordinary
  unmatched finding.
- **Adjudication** after the found verdicts: the **pool** of a run is every finding that satisfies no truth item
  and is no decoy hit. A seeded random sample of **up to 20** pool findings per run (seed = run code) is judged
  `valid` / `invalid` / `disputed`, with `duplicateOf` where a finding repeats another one.
- **Decoy re-verification:** see `prereg/amendments.md` (decoy hit in ≥2 of 15 runs → the user re-checks the
  decoy before aggregation).

## 4. Outcomes

**Primary:** `recall_seeded` = found seeded items / 25, per run.

**Secondary** (per run, `scripts/lib/aggregate.mjs`):

| Metric | Definition |
|---|---|
| recall by area | found / seeded items of that area (5 each) |
| recall by difficulty | found / seeded items of that difficulty (easy, medium, hard) |
| recall_crossArea | over seeded items with `crossArea: true` |
| recall_historical | over T31-T34; never mixed into the primary |
| decoy_hits | number of decoys with `fellForDecoy` |
| precision | (satisfying findings + valid_rate × pool size) / all findings; valid_rate = valid share of the adjudication sample, `disputed` counted half; decoy hits count as invalid. Reported with pool and sample size |
| severity_ok | share of found items whose first satisfying finding's severity is within one level of the truth severity (critical > high > medium > low) |
| duplicates | per 100 findings: satisfying findings beyond the first per item, plus duplicate pairs in the sample (a mutual `duplicateOf` pair once) × pool size / sample size |
| cost, time, tokens | `total_cost_usd`, wall-clock `duration_s`, input / cache-write / cache-read / output tokens |
| efficiency | recall_seeded per dollar and per hour (descriptive) |
| skills_loaded | mode skills only: which `oc-*` skills were loaded and when (descriptive) |
| team communication | team only: `SendMessage` count, peer messages between specialists (descriptive) |

**Report quality** (added before any test-set run, see amendments): the blind judge scores each run's
`REPORT.md` against its `findings.json` (`scripts/review/report-packets.mjs`, prompt `judge-report.md`, one
no-tools session per run) on five criteria, whole numbers 1-5: `faithful` (agrees with `findings.json`),
`structure` (summary, severity order, one section per area, next steps, as the task asks), `actionable` (where,
what goes wrong, what to change), `prioritized` (what to fix first and why), `clear` (concise, no repetition).
The judge does not judge whether findings are real (that is precision) and is told not to reward length.
`report_quality` = mean of the five; a run without `REPORT.md` scores 1 on each. Reported per criterion too.

## 5. Notable rule

Per mode: mean ± sd (sample sd, n−1) over its eligible runs. A difference between two modes (or two groups) on a
metric is **notable** only if |mean A − mean B| exceeds the larger of the two sds and, **for recall_seeded only**,
the difference points the same way in at least 3 of the 5 areas. Otherwise "no clear difference". With fewer than
2 runs in a mode the rule is "not applicable". Reported for every pair of modes on: recall_seeded,
recall_crossArea, recall by difficulty, recall_historical, precision, severity_ok, decoy_hits, duplicates,
report_quality, cost, time. No claims of statistical significance: n = 3 per mode, a pilot.

## 6. Hypotheses

Each group pools the eligible runs of its modes; the notable rule of §5 applies to the pooled runs.

| | Hypothesis | Comparison | Supported if |
|---|---|---|---|
| H1 | Specialist knowledge raises recall | {mega, skills, subagents, team} vs {baseline} on recall_seeded | notable and higher for the group |
| H2 | Mega costs more than skills at equal or lower recall | mega vs skills on cost_usd and recall_seeded | cost notably higher for mega **and** recall_seeded not notably higher for mega |
| H3 | Separate contexts raise recall, mainly on hard bugs | {subagents, team} vs {mega, skills} on recall_seeded and recall_diff_hard | recall_seeded notably higher for {subagents, team}; "mainly on hard bugs" additionally needs recall_diff_hard notably higher |
| H4 | The team has fewer duplicates and better cross-area findings | team vs subagents on duplicates and recall_crossArea | duplicates notably lower **and** recall_crossArea notably higher for team |
| H5 | Separate contexts write better reports | {subagents, team} vs {mega, skills} on report_quality | notable and higher for {subagents, team} |

Answers: **supported**, **contradicted** (notable difference in the opposite direction on the hypothesis' main
metric: recall_seeded for H1 and H3, cost for H2, either metric for H4, report_quality for H5), or **no clear difference**. A partial
result (one of two conditions) is reported as such, not as supported.

## 7. Human check

- **Sample** (`scripts/review/human-sample.mjs`, seeded; amended 2026-11-29: only decisions with at least one
  candidate finding, the rest agreed automatically): ⌈10 %⌉ of all found decisions (seeded and historical
  items, plus decoy `fellForDecoy` decisions), half `true` and half `false` (topped up from the other stratum if
  one is too small); every adjudication verdict `disputed`; 10 random other adjudication verdicts; **5 report
  pairs**: two runs of the same round whose report_quality differs (rounds in turn, seeded), sides A / B seeded,
  the human picks the better report and the judge's answer is the one with the higher score.
- **Page:** one card per decision with criterion, finding(s) and code excerpt; run modes are not shown; the
  judge's decision is revealed only after the human's answer (agree / disagree, optional note).
- **Rule:** if the human disagrees with **more than 20 %** of the sampled found decisions, the human re-judges
  all found decisions and the human's result becomes primary. Adjudication and report-pair disagreements are
  reported with their share; they do not change the precision or report_quality. If the human disagrees on 3 or
  more of the 5 report pairs, report_quality and H5 are reported as unreliable.

## 8. Reporting

- `results/test/summary.md` / `summary.json` from `scripts/aggregate.mjs`; `results/REPORT.md` written from them.
- Per mode, per area, per difficulty and per item (which run found which bug); historical separately; decoys and
  precision; severity; duplicates; report quality per criterion; cost, time and tokens (the mega-prompt's
  context cost explicitly); skills loaded; team communication; H1-H5 with the answer of §6; every deviation and
  amendment.
- **Limitations stated:** n = 3 per mode; the seeded bugs, decoys, references, prompts and judging were all
  designed by the same model family as the agents under test, and no hidden bugs check for this; judge leniency
  as measured by the human check.
- Wording: a pilot. "Notable" is not "significant".
