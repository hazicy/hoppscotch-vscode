import { parseArgs } from "node:util";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { executeHttp } from "@onapi/runtime/http/execute";

const help = `Usage: onapi run <collection.json> [options]

Run a Hoppscotch collection of REST or GraphQL requests.
  --env <file>            Hoppscotch environment JSON
  --request <name-or-id>  Execute one uniquely named request or request ID
  --reporter <format>     cli (default), json, junit
  --output <file>         Write the report to a file instead of stdout
  --timeout <ms>          Overall run deadline (default 60000)
  --help                 Show help

Exit codes: 0 passed, 1 assertions/execution failed, 2 invalid input.
Environment changes stay in memory. Reports omit request bodies and credentials.
`;
const xml = (value) =>
  String(value)
    .replace(
      /[<>&"']/g,
      (c) =>
        ({
          "<": "&lt;",
          ">": "&gt;",
          "&": "&amp;",
          '"': "&quot;",
          "'": "&apos;",
        })[c],
    )
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
const readJson = async (file) =>
  JSON.parse(await readFile(resolve(file), "utf8"));

function readRequests(collection) {
  if (
    !collection ||
    typeof collection.name !== "string" ||
    !Array.isArray(collection.requests) ||
    !Array.isArray(collection.folders)
  ) {
    throw new Error(
      "Expected a Hoppscotch collection with name, requests and folders",
    );
  }
  for (const request of collection.requests) {
    if (
      !request ||
      typeof request.name !== "string" ||
      !Array.isArray(request.headers) ||
      !request.auth ||
      !(
        (typeof request.endpoint === "string" &&
          typeof request.method === "string" &&
          Array.isArray(request.params) &&
          request.body) ||
        (typeof request.url === "string" &&
          typeof request.query === "string" &&
          typeof request.variables === "string")
      )
    ) {
      throw new Error(`Invalid request in collection ${collection.name}`);
    }
  }
  return [...collection.requests, ...collection.folders.flatMap(readRequests)];
}

function readVariables(environment) {
  if (!Array.isArray(environment?.variables)) {
    throw new Error("Expected a Hoppscotch environment with a variables array");
  }
  return Object.fromEntries(
    environment.variables.map((variable) => {
      const value =
        variable?.currentValue ?? variable?.value ?? variable?.initialValue;
      if (typeof variable?.key !== "string" || typeof value !== "string") {
        throw new Error(
          "Expected Hoppscotch environment variables with string keys and values",
        );
      }
      return [variable.key, value];
    }),
  );
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      env: { type: "string" },
      request: { type: "string" },
      reporter: { type: "string", default: "cli" },
      output: { type: "string" },
      timeout: { type: "string", default: "60000" },
      help: { type: "boolean" },
    },
  });
  if (values.help || positionals.length === 0) {
    process.stdout.write(help);
    return;
  }
  if (positionals[0] !== "run" || positionals.length !== 2) {
    throw new Error("Expected: onapi run <collection.json>");
  }
  if (!["cli", "json", "junit"].includes(values.reporter)) {
    throw new Error("Unknown reporter");
  }
  const timeout = Number(values.timeout);
  if (!Number.isSafeInteger(timeout) || timeout <= 0 || timeout > 2147483647) {
    throw new Error("Timeout must be a positive integer up to 2147483647");
  }
  const collection = await readJson(positionals[1]);
  const collections = Array.isArray(collection) ? collection : [collection];
  const requests = collections.flatMap(readRequests);
  if (
    values.output &&
    [positionals[1], values.env]
      .filter(Boolean)
      .some((file) => resolve(file) === resolve(values.output))
  ) {
    throw new Error("Output must not overwrite an input file");
  }
  let variables = values.env ? readVariables(await readJson(values.env)) : {};
  const selected = values.request
    ? requests.filter(
        (request) =>
          request.name === values.request || request.id === values.request,
      )
    : requests;
  if (values.request && selected.length !== 1) {
    throw new Error(`Expected one matching request, found ${selected.length}`);
  }
  const report = {
    collection: collections.map(({ name }) => name).join(", ") || "Hoppscotch",
    requests: [],
    assertions: [],
    errors: [],
  };
  const controller = new AbortController();
  let interrupted = false;
  const stop = () => {
    interrupted = true;
    controller.abort(new Error("Run interrupted"));
  };
  const signal = AbortSignal.any([
    controller.signal,
    AbortSignal.timeout(timeout),
  ]);
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  try {
    for (const request of selected) {
      signal.throwIfAborted();
      try {
        const response = await executeHttp(request, {
          variables,
          timeoutMs: timeout,
          signal,
          scriptWorker: new URL("./sandbox/worker.mjs", import.meta.url),
        });
        variables = response.variables;
        report.assertions.push(...response.assertions);
        report.requests.push({
          name: request.name,
          code: response.status,
          responseTime: response.durationMs,
        });
      } catch (error) {
        signal.throwIfAborted();
        report.errors.push(`${request.name}: ${error.message}`);
      }
    }
  } catch (error) {
    report.errors.push(error.message);
  } finally {
    process.removeListener("SIGINT", stop);
    process.removeListener("SIGTERM", stop);
  }
  const failed = report.assertions.filter((a) => a.error && !a.skipped).length;
  report.summary = {
    requests: report.requests.length,
    assertions: report.assertions.length,
    failed,
    errors: report.errors.length,
  };
  let output;
  if (values.reporter === "json") {
    output = JSON.stringify(report, null, 2);
  } else if (values.reporter === "junit") {
    const cases = report.assertions.map(
      (a) =>
        `<testcase name="${xml(a.name)}">${a.skipped ? "<skipped/>" : a.error ? `<failure message="${xml(a.error)}"/>` : ""}</testcase>`,
    );
    for (const error of report.errors) {
      cases.push(
        `<testcase name="execution"><error message="${xml(error)}"/></testcase>`,
      );
    }
    if (cases.length === 0) {
      for (const request of report.requests) {
        cases.push(`<testcase name="${xml(request.name)}"/>`);
      }
    }
    output = `<?xml version="1.0" encoding="UTF-8"?>\n<testsuite name="${xml(report.collection)}" tests="${cases.length}" failures="${failed}" errors="${report.errors.length}" skipped="${report.assertions.filter((a) => a.skipped).length}">${cases.join("")}</testsuite>`;
  } else {
    output = `${report.collection}: ${report.requests.length} requests, ${report.assertions.length} assertions, ${failed} failed, ${report.errors.length} errors\n${[...report.assertions.filter((a) => a.error).map((a) => `${a.name}: ${a.error}`), ...report.errors].join("\n")}`;
  }
  if (values.output) {
    await writeFile(resolve(values.output), `${output}\n`);
  } else {
    process.stdout.write(`${output}\n`);
  }
  process.exitCode = interrupted ? 130 : failed || report.errors.length ? 1 : 0;
}
main().catch((error) => {
  process.stderr.write(`onapi: ${error.message}\n`);
  process.exitCode = 2;
});
