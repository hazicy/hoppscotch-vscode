import { owners } from "../helpers/executionOwners.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import load, { nativeDependency } from "../helpers/loadTypeScript.mjs";

const { ExecutionService } = await load(
  "packages/runtime/src/execution/service.ts",
  nativeDependency,
);
const plain = (value) => JSON.parse(JSON.stringify(value));
const variable = (key, value) => ({ key, value });
function config() {
  return {
    http: {
      collection: { info: { name: "Test" }, item: [] },
      activeEnvironment: "env",
      environments: [
        { id: "env", name: "Environment", values: [variable("token", "base")] },
      ],
      options: {
        globals: { values: [variable("shared", "base")] },
        requester: { cookieJar: { cookies: [] } },
      },
    },
  };
}
async function fixture() {
  const adapters = [];
  const configs = { one: config(), two: config() };
  const results = [];
  const context = {
    subscriptions: [],
    globalState: { get: () => ({ currentProject: { project_id: "one" } }) },
  };
  const project = (ctx) =>
    ctx.globalState.get("userConfig").currentProject.project_id;
  class HttpAdapter {
    protocol = "http";
    cancelled = false;
    constructor() {
      adapters.push(this);
    }
    execute(request, executionContext) {
      this.request = request;
      this.executionContext = executionContext;
      return new Promise((resolve) => {
        this.resolve = resolve;
      });
    }
    publish(event) {
      this.executionContext.publish({
        protocol: "http",
        type: "runtime.event",
        native: event,
      });
    }
    finish(event = { type: "done" }) {
      this.publish(event);
      this.resolve(event);
    }
    cancel() {
      this.cancelled = true;
    }
  }
  const runner = await load(
    "apps/extension/src/features/requests/execution/http-runner.ts",
    (id) => {
      if (id.endsWith("/execution/owners")) return owners;
      if (id === "vscode")
        return { workspace: { getConfiguration: () => ({ get: () => "" }) } };
      if (id.endsWith("/hoppscotch/mapper"))
        return { mapEditorRequest: () => ({}) };
      if (id.endsWith("/network-settings"))
        return { networkFromSettings: () => ({}) };
      if (id === "@onapi/runtime/http/adapter") return { HttpAdapter };
      if (id === "../../../platform/execution/service")
        return { executionService: new ExecutionService() };
      if (
        /\/(?:project-config|request-storage|report-storage|collection-order|import-curl|prepare-options|html|host-utils|user-config)$/.test(
          id,
        )
      )
        return {
          getApiList: () => [],
          getApiListName: (ctx) => project(ctx),
          getCurrentProjectConfig: (ctx) => configs[project(ctx)],
          getProjectWorkspace: (ctx) => ({
            projectId: project(ctx),
            userId: -1,
          }),
          getProjectConfig: (_ctx, workspace) => configs[workspace.projectId],
        };
      if (id === "../request-status")
        return { setRequestResult: (...args) => results.push(args) };
      if (id === "@onapi/shared")
        return {
          createDefaultHttpConfig: () => config().http,
          toPostmanCollection() {},
        };
      return nativeDependency(id);
    },
    { URL },
  );
  const run = (owner, options = {}, events = []) =>
    runner.runCollection(
      [],
      options,
      context,
      (event) => events.push(event),
      owner,
    );
  return { runner, adapters, configs, results, context, run };
}

test("tabs execute independently and stopping one preserves the other", async () => {
  const f = await fixture();
  const a = {},
    b = {};
  const eventsA = [],
    eventsB = [];
  const first = f.run(a, {}, eventsA),
    second = f.run(b, {}, eventsB);
  assert.equal(f.adapters.length, 2);
  assert.equal(f.adapters[0].cancelled, false);
  f.runner.stopWorker(a);
  assert.equal(f.adapters[0].cancelled, true);
  assert.equal(f.adapters[1].cancelled, false);
  f.adapters[0].finish({
    type: "done",
    globals: { values: [variable("cancelled", "bad")] },
  });
  f.adapters[1].finish({
    type: "done",
    globals: {
      values: [variable("shared", "base"), variable("second", "saved")],
    },
  });
  await Promise.all([first, second]);
  assert.deepEqual(plain(f.configs.one.http.options.globals.values), [
    variable("shared", "base"),
  ]);
  assert.notEqual(eventsA[0].sessionId, eventsB[0].sessionId);
  assert.ok(eventsA.every((event) => event.sessionId === eventsA[0].sessionId));
  assert.ok(eventsB.every((event) => event.sessionId === eventsB[0].sessionId));
});

test("replacing a tab does not let old completion unregister the new execution", async () => {
  const f = await fixture(),
    owner = {};
  const old = f.run(owner),
    current = f.run(owner);
  assert.equal(f.adapters[0].cancelled, true);
  f.adapters[0].finish();
  await old;
  f.runner.stopWorker(owner);
  assert.equal(f.adapters[1].cancelled, true);
  f.adapters[1].finish();
  await current;
});

test("workspace switch keeps response status in the original workspace", async () => {
  const f = await fixture(),
    owner = {};
  const pending = f.run(owner);
  f.context.globalState.get = () => ({ currentProject: { project_id: "two" } });
  f.adapters[0].publish({
    type: "request",
    item: { id: "request" },
    response: { code: 200 },
  });
  f.adapters[0].finish({
    type: "done",
    globals: { values: [variable("shared", "original workspace")] },
  });
  await pending;
  assert.equal(f.results[0][0], "one");
  assert.equal(f.configs.one.http.options.globals.values[0].value, "base");
  assert.equal(f.configs.two.http.options.globals.values[0].value, "base");
});

test("disposing the extension context cancels all of its active sessions", async () => {
  const f = await fixture();
  const a = f.run({}),
    b = f.run({});
  assert.equal(f.context.subscriptions.length, 1);
  f.context.subscriptions[0].dispose();
  assert.ok(f.adapters.every((adapter) => adapter.cancelled));
  f.adapters.forEach((adapter) => adapter.finish());
  await Promise.all([a, b]);
});

test("cancelled preparation cannot start later or cancel a newer reservation", async () => {
  const f = await fixture();
  const owner = {};
  f.runner.reserveHttpExecution(owner, "A", f.context);
  f.runner.stopWorker(owner, "A");
  f.runner.reserveHttpExecution(owner, "B", f.context);
  const events = [];
  await f.runner.runCollection(
    [],
    {},
    f.context,
    (e) => events.push(e),
    owner,
    "A",
  );
  assert.equal(f.adapters.length, 0);
  const current = f.runner.runCollection(
    [],
    {},
    f.context,
    (e) => events.push(e),
    owner,
    "B",
  );
  assert.equal(f.adapters.length, 1);
  assert.equal(events[0].sessionId, "B");
  f.runner.stopWorker(owner, "A");
  assert.equal(f.adapters[0].cancelled, false);
  f.runner.stopWorker(owner, "B");
  assert.equal(f.adapters[0].cancelled, true);
  f.adapters[0].finish();
  await current;
});
