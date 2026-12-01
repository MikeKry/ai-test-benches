# Claude Code: when do subagents and agent teams pay off?

The follow-up to [`01_subagenti-vs-agentni-tymy/`](../01_subagenti-vs-agentni-tymy/README.md). There, one agent beat
subagents and agent teams on three implementation tasks. This benchmark gives Claude Code a task that can be
split by expertise and where nobody edits the same files: **analysing code and writing a report**.

Write-up: [When do agent teams and subagents pay off?](https://mkuzela.cz/en/blog/kdy-se-vyplati-agentni-tymy-a-subagenti/)
(Czech: [Kdy se vyplatí použít agentní týmy a subagenty](https://mkuzela.cz/cs/blog/kdy-se-vyplati-agentni-tymy-a-subagenti/))

## The task

The agent analyses six OrchardCore modules (OpenId, Media, Lists, Tenants, Queries, Sitemaps; 32.9k lines of C#)
for problems in five areas: security, performance, code quality, concurrency and multi-tenancy. It writes
`findings.json` (schema in `prompts/findings-format.md`) and a `REPORT.md` for developers. It changes no code.

Every mode gets the same expert instructions, about 18k tokens per area (`refs/`), delivered in a different way:

| Mode | What the agent has |
|---|---|
| `baseline` | the task only |
| `mega` | all five instruction files in one `CLAUDE.md` (~90k tokens, always in context) |
| `skills` | the five files as skills (`oc-*`), loaded on demand; Claude Code's bundled skills are switched off |
| `subagents` | five specialist subagents (`.claude/agents/oc-*-reviewer.md`), one area each; the lead merges their JSON |
| `team` | the same five specialists as a real agent team (interactive session, `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1`) |

`modes/<mode>/` holds exactly what is copied into the workspace for that mode; `scripts/build-modes.mjs`
generates it from `refs/`. The prompt is `prompts/task.md` plus the mode prompt (`mode-single.md`,
`mode-subagents.md`, `mode-team.md`).

## Ground truth

| Set | Content | Use |
|---|---|---|
| `groundtruth/dev/` | 8 seeded bugs, 2 decoys in Taxonomies and Autoroute | calibration of difficulty, matching window and judge |
| `groundtruth/test/` | 25 seeded bugs (5 per area: 2 easy, 2 medium, 1 hard), 4 historical bugs (upstream fixes reverted), 9 decoys (correct code that looks wrong) | the measurement |

Each item in `bugs.json` has its location, mechanism, severity and a `foundCriterion`: a finding counts only if it
states every element of the criterion. `patches/` are the seeded and historical bugs as git patches.
`groundtruth/test/REVIEW.md` is the test set as it was reviewed before the runs.

## Pre-registration

`prereg/rubric.md` (runs, eligibility, judging, outcomes, the "notable" rule, hypotheses H1-H5, human check) was
committed before the first test-set run. `prereg/MANIFEST.sha256` holds the hashes of everything that defines
the measurement. Every later change, with its date and reason, is in `prereg/amendments.md`.

## Scoring

1. `scripts/match.mjs`: candidate findings within 10 lines of an item (plus `altLocations`).
2. `scripts/review/`: a blind judge (`claude-opus-5-5`, one session without tools per packet) sees runs only
   as random codes:
   - **found packets**: one per truth item; did a run's finding state the criterion, or fall for the decoy?
   - **adjudication**: a sample of up to 20 other findings per run, judged valid / invalid / disputed;
   - **report quality**: each `REPORT.md` against its `findings.json`, five criteria scored 1-5.
3. **Human check**: a seeded sample on a page (`human-page.mjs`); `human-compare.mjs` applies the
   pre-registered agreement rule.
4. `scripts/aggregate.mjs`: per-run metrics, mean ± sd per mode, the notable rule and the hypothesis
   comparisons.

## What is not here

Only the benchmark itself. Not included:
- finished runs, transcripts, judge verdicts and the human answers (each run writes to `results/`, scoring to
  `review/`, both git-ignored);
- the snapshots: rebuild them from the patches (below). Their commit hashes will differ from
  `snapshots/*.env`, because the snapshot commit records the build time.

## Running it

Needs Git Bash (on Windows), Node 22, the .NET SDK 11.0.100 and Claude Code. Copy `config.env.example` to
`config.env` and set:

- `BENCH_UPSTREAM`: a local clone of [OrchardCore](https://github.com/OrchardCMS/OrchardCore) that contains the
  base commit `c5583e57`;
- `BENCH_HOME`: a folder **outside** this repository; snapshots and workspaces go there, so agents cannot read
  the ground truth;
- `BENCH_BASELINE_XML`: test results of the base commit; run
  `../01_subagenti-vs-agentni-tymy/orchardcore-backlog/scripts/baseline.sh` once and point to its
  `regression-OrchardCore.Tests.xml`.

The team mode drives an interactive session with `tools/interactive-run/` (`npm install` there once).

```bash
cd analysis-report
npm test                                        # unit tests of the harness
bash scripts/prep/build-snapshot.sh dev         # and test; pristine is only for authoring patches
bash scripts/prep/verify-snapshot.sh test       # builds and runs the tests, about 15 minutes
bash scripts/probe.sh baseline                  # then mega, skills, subagents, team: checks tools, skills, agents, context
bash scripts/run.sh team test 1                 # one run: <mode> <dev|test> <number>
bash scripts/batch.sh                           # all 15 runs in rotated order; stops on an account limit
```

Scoring (set `REVIEW_SET=test`):

```bash
node scripts/review/runs.mjs && node scripts/review/packets.mjs
bash scripts/review/judge.sh found && node scripts/review/collect.mjs found
node scripts/review/adjudication.mjs && bash scripts/review/judge.sh adjudicate && node scripts/review/collect.mjs
node scripts/review/report-packets.mjs && bash scripts/review/judge.sh report && node scripts/review/collect.mjs report
node scripts/review/human-sample.mjs && node scripts/review/human-page.mjs
node scripts/aggregate.mjs test
```

Runs cost real tokens. In the write-up, the 15 runs cost $38.60 at API prices. Attempts stopped by the account's
spend limit cost another $14.20, and the blind judge $7.50.
