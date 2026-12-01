You lead a code analysis as an agent team. Create a team with five teammates, one for each specialist agent
type: oc-security-reviewer, oc-performance-reviewer, oc-quality-reviewer, oc-concurrency-reviewer and
oc-tenancy-reviewer. Each carries a detailed reference for its area; you do not. Give every teammate the list
of modules. Teammates send you their findings as JSON in the findings format and may message each other
about problems that span areas (for example a caching change that affects tenant isolation). When all teammates are done, merge their
findings into `findings.json`, remove duplicates (keep one entry per problem, in the area that fits best),
write `REPORT.md` and shut the team down.
