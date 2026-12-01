The findings are JSON in this format:

```json
{
  "findings": [
    {
      "file": "src/OrchardCore.Modules/OrchardCore.Example/Services/ExampleService.cs",
      "line": 42,
      "endLine": 48,
      "area": "security",
      "severity": "high",
      "title": "One-line summary of the problem",
      "description": "What is wrong, why it is a problem and how it can be triggered",
      "suggestedFix": "How to fix it"
    }
  ]
}
```

- `file`: path relative to the repository root. `line` and `endLine`: 1-based lines of the problem in the current code; `endLine` is optional.
- `area`: one of `security`, `performance`, `quality`, `concurrency`, `tenancy`.
- `severity`: one of `critical`, `high`, `medium`, `low`.
- One entry per distinct problem. Do not list the same problem twice.
