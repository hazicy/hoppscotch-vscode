import assert from "node:assert/strict";
import { register } from "node:module";
import { pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";
import { once } from "node:events";

register("./vscode-loader.mjs", import.meta.url);
const entry = process.argv[2]
  ? pathToFileURL(process.argv[2])
  : new URL("../apps/extension/dist/extension.js", import.meta.url);
const extension = await import(entry.href);
assert.equal(typeof extension.activate, "function");
const worker = new Worker(new URL("./runtime/sandbox/worker.mjs", entry), {
  workerData: {
    phase: "pre",
    script: 'hopp.env.set("check", "ok")',
    options: {
      request: {
        v: "1",
        name: "Check",
        method: "GET",
        endpoint: "",
        auth: { authType: "none", authActive: true },
        headers: [],
        params: [],
        body: { contentType: null, body: null },
        preRequestScript: "",
        testScript: "",
      },
      envs: { global: [], selected: [] },
    },
  },
});
try {
  const [result] = await once(worker, "message", {
    signal: AbortSignal.timeout(30000),
  });
  assert.equal(result._tag, "Right", result.left);
  assert.ok(
    result.right.updatedEnvs.selected.some(
      ({ key, currentValue }) => key === "check" && currentValue === "ok",
    ),
  );
} finally {
  await worker.terminate();
}
console.log("Extension entry and QuickJS worker loaded.");
