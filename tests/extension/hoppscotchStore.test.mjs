import assert from "node:assert/strict";
import { test } from "node:test";
import load from "../helpers/loadTypeScript.mjs";

const workspace = "apiList:team";

async function fixture({ writeCollections, readCollections }) {
  const notifications = [];
  const { HoppscotchStore } = await load(
    "apps/extension/src/hoppscotch/store.ts",
    (id) => {
      if (id === "../storage/index") return { repositories: new WeakMap() };
      if (id === "../storage/events") {
        return { storageChanged: { fire: (key) => notifications.push(key) } };
      }
      if (id === "./client") return { HoppscotchGraphQLClient: class {} };
      if (id === "./collections") {
        return {
          isCollectionRecord: () => true,
          writeCollections,
          readCollections,
          preserveCollectionIds: (_, rows) => rows,
        };
      }
      if (id === "./auth") return { getHoppscotchSession: async () => ({}) };
      if (id === "./workspace-store")
        return { getWorkspaceStore: () => ({ readSnapshot: () => undefined }) };
      throw new Error(`Unexpected dependency ${id}`);
    },
  );
  const store = new HoppscotchStore({});
  await store.start();
  return { store, notifications };
}

const row = (id) => ({ id, kind: "folder", name: id, parentId: "0" });

test("cloud collection changes commit in order after the server responds", async () => {
  const calls = [];
  const gate = Promise.withResolvers();
  const began = Promise.withResolvers();
  const { store, notifications } = await fixture({
    async writeCollections(_client, teamId, previous, next) {
      calls.push([teamId, previous.map(({ id }) => id).join(",")]);
      if (calls.length === 1) {
        began.resolve();
        await gate.promise;
      }
      return next;
    },
  });
  const first = store.updateCollections(workspace, (rows) => [
    ...rows,
    row("a"),
  ]);
  await began.promise;
  const second = store.updateCollections(workspace, (rows) => [
    ...rows,
    row("b"),
  ]);
  assert.equal(store.get(workspace, []).length, 0);
  assert.equal(notifications.length, 0);
  gate.resolve();
  assert.equal(await first, true);
  assert.equal(await second, true);
  assert.deepEqual(calls, [
    ["team", ""],
    ["team", "a"],
  ]);
  assert.deepEqual(notifications, [workspace, workspace]);
});

test("a rejected collection write recovers the latest server snapshot", async () => {
  const { store } = await fixture({
    async writeCollections() {
      throw new Error("Mutation rejected");
    },
    async readCollections() {
      return [row("remote")];
    },
  });
  await assert.rejects(
    store.updateCollections(workspace, () => [row("local")]),
    /Mutation rejected/,
  );
  assert.equal(store.get(workspace, [])[0].id, "remote");
});
