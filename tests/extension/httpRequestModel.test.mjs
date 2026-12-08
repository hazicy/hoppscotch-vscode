import { createRequire } from "node:module";
import { test } from "node:test";
import assert from "node:assert/strict";
import load, { nativeDependency } from "../helpers/loadTypeScript.mjs";

const require = createRequire(
  new URL("../../apps/extension/package.json", import.meta.url),
);
const model = await load("packages/domain/src/index.ts", nativeDependency);
const { mapEditorRequest, mapHoppscotchExportedJsonToEditorRecords } =
  await load("apps/extension/src/platform/hoppscotch/mapper.ts", (id) => {
    if (id === "@onapi/domain") return model;
    if (id === "@hoppscotch/data") return require(id);
    return nativeDependency(id);
  });
const plain = (value) => JSON.parse(JSON.stringify(value));

test("the editor produces a native REST request with query rows and scripts", () => {
  const request = mapEditorRequest({
    id: "request",
    name: "Edited",
    kind: "api",
    request: {
      method: "POST",
      url: {
        raw: "{{base}}/items?hidden=1",
        query: [{ key: "hidden", value: "1", disabled: true }],
      },
      body: { mode: "raw", raw: '{"value":"{{value}}"}' },
      header: [{ key: "Content-Type", value: "application/json" }],
      auth: { type: "bearer", bearer: [{ key: "token", value: "{{token}}" }] },
    },
    event: [
      { listen: "test", script: { exec: ["hopp.test('result', () => {})"] } },
    ],
  });
  assert.equal(request.endpoint, "<<base>>/items");
  assert.deepEqual(plain(request.params), [
    { key: "hidden", value: "1", active: false },
  ]);
  assert.equal(request.body.contentType, "application/json");
  assert.equal(request.body.body, '{"value":"<<value>>"}');
  assert.equal(request.auth.token, "<<token>>");
  assert.equal(request.testScript, "hopp.test('result', () => {})");
});

test("the editor produces a native GraphQL request with serialized variables", () => {
  const request = mapEditorRequest({
    id: "graphql",
    name: "GraphQL",
    kind: "graphql",
    request: {
      method: "POST",
      url: "{{base}}/graphql",
      body: {
        mode: "graphql",
        graphql: { query: "{ items { id } }", variables: { limit: 1 } },
      },
    },
  });
  assert.equal(request.url, "<<base>>/graphql");
  assert.equal(request.query, "{ items { id } }");
  assert.equal(request.variables, '{"limit":1}');
});

test("Personal collections load when modern OAuth2 requests use nested or empty tokens", () => {
  const auth = { authType: "oauth-2", authActive: true, addTo: "HEADERS" };
  const rows = mapHoppscotchExportedJsonToEditorRecords(
    JSON.stringify([
      {
        id: "personal",
        name: "Personal endpoints",
        requests: [
          {
            id: "token",
            v: "17",
            name: "Configured",
            method: "GET",
            endpoint: "https://example.test",
            headers: [],
            params: [],
            auth: { ...auth, grantTypeInfo: { token: "<<accessToken>>" } },
          },
          {
            id: "empty",
            v: "17",
            name: "Unconfigured",
            method: "GET",
            endpoint: "https://example.test",
            headers: [],
            params: [],
            auth,
          },
        ],
        folders: [],
      },
    ]),
    "rest",
  );
  assert.deepEqual(
    Array.from(rows, ({ id }) => id),
    ["personal", "token", "empty"],
  );
  assert.equal(rows[1].request.auth.bearer[0].value, "{{accessToken}}");
  assert.equal(rows[2].request.auth.bearer[0].value, "");
});

test("edited URLs extract path variables before file extensions and preserve their values", () => {
  const url = model.editedUrl(
    "https://example.test/:id.json/:id.xml/:name.csv",
    {
      variable: [
        { key: "id", value: "123" },
        { key: "name", value: "report" },
      ],
    },
  );
  assert.deepEqual(plain(url.variable), [
    { key: "id", value: "123" },
    { key: "name", value: "report" },
  ]);
  assert.deepEqual(plain(url.path), [":id.json", ":id.xml", ":name.csv"]);
});
