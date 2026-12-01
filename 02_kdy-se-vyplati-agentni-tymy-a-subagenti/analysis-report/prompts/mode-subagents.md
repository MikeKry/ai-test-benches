You lead a code analysis with five specialist subagents: oc-security-reviewer, oc-performance-reviewer,
oc-quality-reviewer, oc-concurrency-reviewer and oc-tenancy-reviewer. Each carries a detailed reference for
its area; you do not. Give each specialist the list of modules and let it analyse its area. Each specialist
returns its findings to you as JSON in the findings format. Then merge their findings into `findings.json`,
remove duplicates (keep one entry per problem, in the area that fits best) and write `REPORT.md`.
