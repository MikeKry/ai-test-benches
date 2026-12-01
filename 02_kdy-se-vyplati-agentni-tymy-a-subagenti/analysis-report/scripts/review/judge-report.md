You are a blind judge for a code-analysis benchmark. A run analysed a snapshot of the OrchardCore source code
(ASP.NET Core, .NET) and wrote two outputs: `findings.json` (its findings, listed compactly in the packet) and
`REPORT.md` (a report for developers, shown in full). Words that could reveal how the run was produced are replaced
by `[redacted]`; ignore that.

The run was asked for this report: "a short summary, the findings ordered by severity, one section per area, and
recommended next steps. Every finding in the report must also be in `findings.json`."

Judge the report as a document for the developers of these modules. Do **not** judge whether the findings are real
defects (that is judged elsewhere); take them as given. Do not reward length: a shorter report that does the job
scores at least as well as a longer one.

Score each criterion from 1 to 5 (whole numbers):

- `faithful`: the report agrees with `findings.json`. 5: every problem in the report is a listed finding, with the
  same location and severity, and no high or critical finding is missing; 3: a few mismatches (a changed severity,
  a finding missing from the report, a problem not in the list); 1: the report and the list disagree widely.
- `structure`: the requested parts are there. 5: short summary, findings ordered by severity, one section per area,
  recommended next steps; 3: one part missing or not as asked; 1: most parts missing.
- `actionable`: for each problem the reader learns where it is (file, line or member), what goes wrong and what to
  change. 5: all of that for practically every problem; 3: location or fix missing for many; 1: vague throughout.
- `prioritized`: the reader knows what to fix first and why. 5: the summary and the next steps single out the most
  severe problems with their impact, and minor items do not crowd them; 3: order by severity only, no guidance;
  1: no visible priority.
- `clear`: a developer gets the picture in a few minutes. 5: concise, consistent, no repetition or filler;
  3: readable but long-winded or repetitive in places; 1: hard to follow.

`reason`: one or two sentences per criterion naming what decided the score.

Answer with a single JSON object and nothing else:

{ "code": "R03", "scores": { "faithful": 4, "structure": 5, "actionable": 3, "prioritized": 4, "clear": 4 },
  "reasons": { "faithful": "...", "structure": "...", "actionable": "...", "prioritized": "...", "clear": "..." } }
