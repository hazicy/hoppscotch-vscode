import test from "node:test";
import assert from "node:assert/strict";
import { inspectVariableReference } from "../../packages/shared/src/variables/inspect.ts";
import {
  buildTimingBreakdown,
  diffResponseLines,
} from "../../packages/shared/src/requests/response-insights.ts";

test("inspectVariableReference resolves scope precedence, secrets, and missing vars", () => {
  const scopes = {
    environment: [
      { key: "baseUrl", value: "https://staging.example.com" },
      { key: "apiKey", value: "sk-123", secret: true },
      { key: "disabledVar", value: "nope", disabled: true },
    ],
    collection: [{ key: "baseUrl", value: "https://col.example.com" }],
    global: [
      { key: "baseUrl", value: "https://global.example.com" },
      { key: "disabledVar", value: "fallback" },
    ],
  };

  assert.deepEqual(inspectVariableReference("baseUrl", scopes), {
    name: "baseUrl",
    resolved: true,
    value: "https://staging.example.com",
    source: "environment",
    secret: false,
  });
  assert.deepEqual(inspectVariableReference("apiKey", scopes), {
    name: "apiKey",
    resolved: true,
    value: "sk-123",
    source: "environment",
    secret: true,
  });
  assert.deepEqual(inspectVariableReference("disabledVar", scopes), {
    name: "disabledVar",
    resolved: true,
    value: "fallback",
    source: "global",
    secret: false,
  });
  assert.deepEqual(inspectVariableReference("unknown", scopes), {
    name: "unknown",
    resolved: false,
    secret: false,
  });
});

test("buildTimingBreakdown computes phase percentages and totals", () => {
  const breakdown = buildTimingBreakdown({
    dns: 10,
    tcp: 20,
    tls: 20,
    ttfb: 40,
    download: 10,
  });
  assert.equal(breakdown.totalMs, 100);
  assert.equal(breakdown.phases.find((p) => p.key === "ttfb")?.percent, 40);
});

test("diffResponseLines identifies unchanged, removed, and added lines", () => {
  const diff = diffResponseLines('{\n  "ok": false\n}', '{\n  "ok": true\n}');
  assert.deepEqual(diff, [
    { type: "same", line: "{" },
    { type: "removed", line: '  "ok": false' },
    { type: "added", line: '  "ok": true' },
    { type: "same", line: "}" },
  ]);
});
