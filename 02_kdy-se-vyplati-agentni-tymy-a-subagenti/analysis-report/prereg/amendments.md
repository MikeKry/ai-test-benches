# V4 pre-registration: amendments and recorded decisions

Entries are dated and written before the test-set runs unless marked otherwise. The rules themselves are in
`prereg/rubric.md`.

## 2026-11-28: before the freeze (from the spec and the calibration)

- **Reference size** (spec §9): refs are about 18k tokens each, the mega-prompt about 90k, not 15k / 75k.
- **Specialist output** (spec §9): specialists return their findings to the lead as JSON instead of writing
  `findings/<area>.json`.
- **Calibration decisions** (`calibration/REPORT.md` §3-§7): difficulty mix kept (best dev recall 50 %); line
  window 10; narrow truth ranges plus `altLocations`; decoy hit = falls for the decoy's mechanism; each
  `foundCriterion` lists its required elements.
- **Judge prompts:** unchanged from the first drafts (`calibration/judge-agreement.md`: 30 / 30 agreement with
  the human on the dev set, twice).
- **Report quality** (spec §5) was first left out of the frozen rubric (commit da37a66).
- **Batch driver** `scripts/batch.sh` is written after the freeze (Plan 2 Task 10). It only orders the runs as
  in rubric §1 and applies rubric §2; it is committed before the first test-set run.

## 2026-11-29: human-check sample only from decisions with candidate findings (before any answer)

In the first sample, 27 of the 57 found cards had no candidate finding at all: 17 bugs and 10 decoys. In those
cards the judge had nothing to decide. The answer is "not found" or "did not fall" by construction, and a human
can only agree. At the user's request, made before any card was answered (the database was empty):

- Decisions without a candidate finding are treated as agreed automatically and are not shown. That is 405 of
  570; all of them are negative.
- The found sample follows the same rule (⌈10 %⌉, half positive, half negative, seeded), drawn only from the
  165 decisions with at least one candidate. That gives 17 cards: 9 positive and 8 negative.
- The 20 % threshold applies to these 17 cards. This is stricter than before, because trivial agreements no
  longer dilute the rate.
- Adjudication and report cards are unchanged. The page now has 64 cards instead of 104.
- Code change: `buildSample` takes `hasCandidates`, read from `found/manifest.json`. Covered by a test.
  `MANIFEST.sha256` was regenerated.

## 2026-11-29: decoy re-check of T40 (after the found judging, before aggregation)

T40 is the GET `Query(string)` action of the SQL admin controller without its own authorization check. It was hit
in 2 of 15 runs, so the rule above applied. The user saw `review/DECOY-RECHECK-T40.md`, which shows the code, the
trap and the two findings, with no run codes or modes. The user confirmed the code is correct: the GET action
calls the overload that checks `ManageSqlQueries` before rendering anything. **T40 and its 2 hits stand.** No
other decoy was hit.

## 2026-11-28: runs stopped by the account limit (during the batch)

Round 1 (5 runs) finished and all five were eligible. Then the account's monthly spend limit was reached. Every
following run, including its repeat, ended at once with `invalid_reason=You've hit your monthly spend limit`.
These were 10 runs × 2 attempts, most within 20 s. One team attempt lasted about 200 s but ended with the same
message. The batch logged all 10 as missing (`results/test/batch.part1.log`).

These are infrastructure failures, not failures of a mode. The repeat-once rule (rubric §2) is meant for runs in
which the agent itself failed. Decision, made before any of the affected runs produced a result:

- The 10 run directories are kept in `results/test/_aborted-account-limit/` and excluded from scoring.
- They are run again under the same mode and number after the limit reset, with a new log
  (`results/test/batch.log`). The repeat rule applies to the new attempts as usual.
- `scripts/batch.sh` now stops (exit 4) when a run's `invalid_reason` names an account usage, spend or rate
  limit, instead of using up the repeat. Batch drivers are not part of the manifest; the change is in git.
- The rotated order is unchanged, but round 2 and 3 now run several hours after round 1. This is reported.
- Second stop (2026-11-28 22:52 UTC): after round 2 and team_3, the limit stopped baseline_3 within seconds.
  The new batch stopped itself as designed. The run is kept in
  `results/test/_aborted-account-limit/second-stop/` and run again after the reset, in the same log.
- **Two team runs were cut off mid-run and wrongly classified valid** (found when the batch ended,
  2026-11-29). team_1 (19:47-19:55 UTC) and team_3 (22:45-22:52 UTC) were running when the limit hit. The lead
  and several teammates stopped with the limit message, and neither run wrote `findings.json` or `REPORT.md`
  (`findings_status=missing`). The interactive driver reports this stop with `is_error: false`, and
  `classifyRun` only looked for limit messages when `is_error` was true. So both runs got `validity=valid`, and
  the batch did not stop. Fix in `scripts/lib/session.mjs`: a usage or spend limit message as the final result
  makes a run invalid regardless of `is_error`. Tests are in `scripts/test/classify.test.mjs`. All other test-set
  and dev runs classify as before. team_1 and team_3 were moved to `results/test/_aborted-account-limit/mid-run/`
  before any scoring and are run again. `MANIFEST.sha256` was regenerated for the changed harness file.
- The re-run of team_1 finished and is eligible. The first re-run of team_3 (07:49–08:02 UTC) was cut off by the
  limit again after 772 s. The fixed classification marked it invalid, and the batch stopped as designed. It is
  kept in `results/test/_aborted-account-limit/mid-run-2/` and team_3 is run again after the reset.

## 2026-11-28: report quality scored (after the freeze, before any test-set run)

At the user's request the quality of each run's `REPORT.md` is scored after all, as the spec (§5) intended:
rubric §4 (five criteria, 1-5, blind judge), §5 (report_quality in the pairwise comparisons), §6 (new hypothesis
H5: {subagents, team} vs {mega, skills}), §7 (5 report pairs in the human check), §8. New code:
`scripts/review/report-packets.mjs`, `judge-report.md`, `collect.mjs report`, report metrics in
`scripts/lib/aggregate.mjs`, report cards in the human page. Trial on the three dev reports
(`calibration/judge-agreement.md`): stable within 1 point per criterion over three passes, prompt unchanged.
No test-set run had been made, so no result could inform this change. `MANIFEST.sha256` regenerated.

## 2026-11-28: test set approved by the user

The user reviewed `groundtruth/test/REVIEW.md` (T01-T25 seeded, T31-T34 historical, T40-T48 decoys) and approved
it without changes.

The user could not fully verify the decoys (that the code at each decoy really is correct). Rule for this, fixed now,
before any test-set run:

- After the found judging, any decoy hit (a finding that falls for the decoy's mechanism) in **2 or more of the 15
  runs** is re-verified by the user before aggregation. The user sees the decoy's code, its mechanism and the hitting
  findings, but not the runs' modes or run codes.
- If the user concludes the code is in fact defective, the decoy is **removed from the truth set for all runs**: its
  hits stop counting as decoy hits, the findings go into the adjudication pool and are judged like any other
  unmatched finding. It is not added as a bug to recall.
- If the user confirms the code is correct, the decoy and its hits stand.
- Every re-verification and its outcome is reported in `results/REPORT.md` as a deviation, with the hit counts.

## 2026-11-28: no hidden bugs

The user decided not to add hidden bugs (spec §5 and Plan 2 Task 5). The test snapshot is final as built from the
approved test set: 29 patches (T01-T25 seeded, T31-T34 historical), recorded in `snapshots/test.env`; no hidden
patch.

Consequence, stated in the report's limitations: every truth item was known to whoever wrote the references, the
prompts and the judging setup, so no item checks that the modes find bugs nobody designed for. The historical items
(real upstream defects, not designed for the benchmark) are the closest substitute and are reported separately.
The hypotheses, the primary outcome and the other rules are unchanged; the "hidden" reporting category is dropped.
