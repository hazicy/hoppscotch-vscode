import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn, execFileSync } from "node:child_process";
const cli = new URL("../../apps/cli/dist/onapi.js", import.meta.url).pathname;
const run = (args) =>
  new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cli, ...args]);
    let stdout = "",
      stderr = "";
    child.stdout.on("data", (data) => (stdout += data));
    child.stderr.on("data", (data) => (stderr += data));
    child.on("error", reject);
    child.on("exit", (code) => resolve({ code, stdout, stderr }));
  });
test("CLI executes collections, selects Hoppscotch requests and emits CI reports", async () => {
  execFileSync(
    process.execPath,
    [new URL("../../apps/cli/build.mjs", import.meta.url).pathname],
    { stdio: "pipe" },
  );
  const directory = await mkdtemp(join(tmpdir(), "onapi-cli-"));
  const hits = [];
  const server = createServer((req, res) => {
    hits.push(req.url);
    if (req.url === "/hang") return;
    res.setHeader("content-type", "application/json");
    res.end('{"ok":true}');
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const file = join(directory, "collection.json");
  const env = join(directory, "env.json");
  const output = join(directory, "report.xml");
  const request = (name, endpoint, testScript = "") => ({
    v: "1",
    name,
    endpoint,
    method: "GET",
    params: [],
    headers: [],
    auth: { authType: "none", authActive: true },
    body: { contentType: null, body: null },
    preRequestScript: "",
    testScript,
  });
  const collection = (script = "", path = "/ok") => ({
    v: 1,
    name: "CLI <test>",
    requests: [],
    folders: [
      {
        v: 1,
        name: "folder",
        requests: [
          request("selected", "<<base>>" + path, script),
          {
            v: 2,
            name: "query",
            url: "<<base>>/graphql",
            query: "query { hello }",
            variables: '{"name":"world"}',
            headers: [],
            auth: { authType: "none", authActive: true },
          },
        ],
        folders: [],
      },
    ],
  });
  try {
    await writeFile(
      env,
      JSON.stringify({
        variables: [
          {
            key: "base",
            value: `http://127.0.0.1:${server.address().port}`,
          },
        ],
      }),
    );
    await writeFile(file, JSON.stringify(collection()));
    const passed = await run([
      "run",
      file,
      "--env",
      env,
      "--request",
      "selected",
      "--reporter",
      "json",
    ]);
    assert.equal(passed.code, 0, passed.stderr + passed.stdout);
    const report = JSON.parse(passed.stdout);
    assert.equal(report.summary.requests, 1);
    assert.equal(report.summary.assertions, 0);
    assert.deepEqual(hits, ["/ok"]);
    const query = await run([
      "run",
      file,
      "--env",
      env,
      "--request",
      "query",
      "--reporter",
      "junit",
      "--output",
      output,
    ]);
    assert.equal(query.code, 0, query.stderr);
    assert.match(await readFile(output, "utf8"), /<testcase name="query"\/>/);
    assert.deepEqual(hits, ["/ok", "/graphql"]);
    await writeFile(
      file,
      JSON.stringify(
        collection(
          "hopp.test('status', () => hopp.expect(hopp.response.statusCode).toBe(201));",
        ),
      ),
    );
    const scripted = await run([
      "run",
      file,
      "--env",
      env,
      "--request",
      "selected",
      "--reporter",
      "json",
    ]);
    assert.equal(scripted.code, 1, scripted.stderr + scripted.stdout);
    const scriptReport = JSON.parse(scripted.stdout);
    assert.equal(scriptReport.summary.requests, 1);
    assert.equal(scriptReport.summary.failed, 1);
    assert.equal(scriptReport.assertions[0].name, "status");
    await writeFile(file, JSON.stringify(collection("", "/hang")));
    assert.equal(
      (await run(["run", file, "--env", env, "--timeout", "400"])).code,
      1,
    );
    assert.equal((await run(["run", file, "--request", "missing"])).code, 2);
    assert.equal((await run(["run", file, "--output", file])).code, 2);
    assert.equal((await run(["run", file, "--reporter", "invalid"])).code, 2);
    assert.equal((await run(["--help"])).code, 0);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await rm(directory, { recursive: true, force: true });
  }
});
