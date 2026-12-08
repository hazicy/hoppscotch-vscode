# HTTP and GraphQL runtime

The CLI and extension execute Hoppscotch REST and GraphQL requests through
`packages/runtime/src/http/execute.ts`. `undici` sends HTTP traffic, including
GraphQL queries and mutations. The extension publishes response metadata, bytes
and SSE chunks through the shared execution service.

REST pre-request and post-request scripts run in QuickJS workers using
`@hoppscotch/js-sandbox`. The worker returns request changes, run-scoped
variables and assertions. The runtime applies the overall timeout to scripts and
network requests. Cloud environment changes go through the environment editor.

The extension keeps the Hoppscotch workspace snapshot in memory.
`HoppscotchGraphQLClient` owns authenticated API operations and
`HoppscotchStore` serializes collection reads and writes within each workspace.
The request editors use a projection of the stored request payload.
Postman and HAR definitions serve import, export and code generation.

`pnpm build` and `pnpm build:cli` generate the sandbox from the Git commit
pinned in `packages/runtime/build-sandbox.mjs`. The first build needs Git,
Corepack and access to upstream package sources. Subsequent builds reuse the
artifact for that revision. Set `ONAPI_HOPPSCOTCH_SOURCE` to a Git mirror if
needed. The commit and its lockfile still determine the build.
