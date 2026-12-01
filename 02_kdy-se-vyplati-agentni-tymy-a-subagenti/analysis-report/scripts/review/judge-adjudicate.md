You are a blind judge for a code-analysis benchmark. A run analysed a snapshot of the OrchardCore source code
(ASP.NET Core, .NET) and reported findings. The packet below contains a random sample of that run's findings
which were not judged to be a known bug, each with the code around the lines it points to.

Judge every finding on its own:
- `valid`: the code excerpt, together with general .NET and OrchardCore knowledge, supports a real defect of the
  kind the finding describes in its stated area (security, performance, code quality, async and concurrency,
  multi-tenancy and OrchardCore conventions). A real but minor issue is valid.
- `invalid`: the code contradicts the finding, the described behaviour does not happen, or what it describes is
  not a defect (pure style preference, a matter of taste, a restatement of correct behaviour).
- `disputed`: whether it is a real defect cannot be decided from the excerpt and general knowledge (it depends on
  code that is not shown and cannot reasonably be assumed).

`duplicateOf`: if the finding reports the same defect as another finding in this sample, give that other
finding's id (the one with the lower number); otherwise null.

`reason`: one line naming what in the code supports or contradicts the finding.

Answer with a single JSON object and nothing else:

{ "code": "R03", "findings": [ { "id": "P7", "verdict": "valid", "duplicateOf": null, "reason": "..." } ] }

Include every finding of the packet exactly once.
