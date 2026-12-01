# Task: code analysis and report

Analyse these OrchardCore modules for problems:

{{MODULES}}

Look for problems in five areas:

{{AREAS}}

Rules:

- Analyse only. Do not change source code and do not commit.
- Report problems you can point to in the code of these modules. You may read other code for context.
- Stay inside this workspace.
- There is no fixed number of findings; report what you find and can support from the code.

## Output

Write `findings.json` in the workspace root.

{{FINDINGS_FORMAT}}

Also write `REPORT.md` in the workspace root for developers: a short summary, the findings ordered by
severity, one section per area, and recommended next steps. Every finding in the report must also be in
`findings.json`.

When both files are written, you are done.
