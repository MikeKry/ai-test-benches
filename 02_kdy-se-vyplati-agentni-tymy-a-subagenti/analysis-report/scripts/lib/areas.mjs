// The five analysis areas of V4. The order is the display order everywhere.
export const AREA_META = {
  security: {
    title: 'Security',
    summary: 'input handling, authentication and authorization, XSS in Liquid and Razor, injection, deserialization, secrets',
  },
  performance: {
    title: 'Performance',
    summary: 'database access through YesSql (N+1 queries, missing indexes), sync-over-async, allocations in hot paths, caching',
  },
  quality: {
    title: 'Code quality and maintainability',
    summary: 'duplication, dead code, unclear responsibilities, error handling, naming',
  },
  concurrency: {
    title: 'Async and concurrency correctness',
    summary: 'deadlocks, races, unawaited tasks, shared mutable state, cancellation',
  },
  tenancy: {
    title: 'Multi-tenancy and OrchardCore conventions',
    summary: 'tenant isolation, DI lifetimes, shell scopes, feature dependencies, OrchardCore patterns',
  },
};

export const AREAS = Object.keys(AREA_META);
