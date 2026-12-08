# OnAPI CLI

Run a Hoppscotch collection JSON export with the same HTTP runtime as the VS
Code extension. The runner supports REST, GraphQL over HTTP, environment
variables and QuickJS scripts on REST requests.

```sh
pnpm build:cli
node apps/cli/dist/onapi.js run collection.json --env staging.json
node apps/cli/dist/onapi.js run collection.json --request 'Login' --reporter json
node apps/cli/dist/onapi.js run collection.json --reporter junit --output results.xml
```

`--request` selects a unique request name or ID across the collection and its
folders. `--timeout` bounds the run, including scripts and HTTP traffic, and
defaults to 60000 milliseconds. Pass a Hoppscotch environment object with
`variables` containing string `key` and `value` fields. Runtime changes are scoped
to the run.

Exit codes are 0 for success, 1 for execution or assertion failures, 2 for
invalid input or usage, and 130 for an interrupted run. Reports include names,
status codes, timings, assertions and errors. Script-generated text can contain
values accessed by the script.
