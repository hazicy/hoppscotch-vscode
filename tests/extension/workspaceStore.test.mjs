import test from "node:test";
import assert from "node:assert/strict";
import load from "../helpers/loadTypeScript.mjs";
import { createPersonalWorkspace, createTeamWorkspace } from "../../packages/shared/src/hoppscotch/workspace.ts";

function createVscodeStub() {
  const contexts = new Map();
  class EventEmitter {
    listeners = [];
    event = (fn) => {
      this.listeners.push(fn);
      return { dispose() {} };
    };
    fire(value) {
      for (const fn of this.listeners) fn(value);
    }
    dispose() {
      this.listeners = [];
    }
  }
  return {
    contexts,
    vscode: {
      EventEmitter,
      commands: {
        executeCommand: async (cmd, key, value) => {
          if (cmd === "setContext") contexts.set(key, value);
        },
      },
    },
  };
}

test("WorkspaceStore hydrates SWR snapshot on beginSync and updates context keys", async () => {
  const { vscode, contexts } = createVscodeStub();
  const { WorkspaceStore } = await load(
    "apps/extension/src/hoppscotch/workspace-store.ts",
    (id) => (id === "vscode" ? vscode : {}),
  );
  const backing = new Map();
  const context = {
    globalState: {
      get: (k) => backing.get(k),
      update: async (k, v) => {
        backing.set(k, v);
      },
    },
  };

  const store = new WorkspaceStore(context);
  const personal = createPersonalWorkspace();
  await store.markReady(personal, [{ id: "r1", kind: "api", name: "Ping" }], []);
  assert.equal(store.getState().status, "ready");
  assert.equal(contexts.get("onapi.authState"), "signed-in");
  assert.equal(contexts.get("onapi.canEdit"), true);

  // Fresh store instance simulates VS Code reload: beginSync immediately hydrates cached snapshot.
  const reloaded = new WorkspaceStore(context);
  reloaded.beginSync(personal);
  assert.equal(reloaded.getState().status, "syncing");
  assert.equal(reloaded.getState().collections.length, 1);

  // Read-only team workspace sets onapi.canEdit = false.
  const viewerTeam = createTeamWorkspace({ id: "t1", name: "Ops", role: "VIEWER" });
  reloaded.beginSync(viewerTeam);
  assert.equal(contexts.get("onapi.canEdit"), false);

  // Sign out resets auth context.
  reloaded.markSignedOut();
  assert.equal(reloaded.getState().status, "signed-out");
  assert.equal(contexts.get("onapi.authState"), "signed-out");
});
