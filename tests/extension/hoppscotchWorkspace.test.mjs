import test from "node:test";
import assert from "node:assert/strict";
import {
  PERSONAL_WORKSPACE_ID,
  canEditWorkspace,
  createPersonalWorkspace,
  createTeamWorkspace,
  isPersonalWorkspace,
} from "../../packages/shared/src/hoppscotch/workspace.ts";

test("personal workspace defaults to owner and editable", () => {
  const ws = createPersonalWorkspace();
  assert.equal(ws.id, PERSONAL_WORKSPACE_ID);
  assert.equal(ws.kind, "personal");
  assert.equal(ws.role, "OWNER");
  assert.equal(isPersonalWorkspace(ws), true);
  assert.equal(canEditWorkspace(ws), true);
});

test("team workspace enforces Hoppscotch role edit permissions", () => {
  const owner = createTeamWorkspace({ id: "t1", name: "Core", role: "OWNER" });
  const editor = createTeamWorkspace({ id: "t2", name: "App", role: "EDITOR" });
  const viewer = createTeamWorkspace({ id: "t3", name: "Ops", role: "VIEWER" });
  const unknown = createTeamWorkspace({
    id: "t4",
    name: "Guest",
    role: "UNKNOWN",
  });

  assert.equal(isPersonalWorkspace(owner), false);
  assert.equal(canEditWorkspace(owner), true);
  assert.equal(canEditWorkspace(editor), true);
  assert.equal(canEditWorkspace(viewer), false);
  assert.equal(unknown.role, "VIEWER");
  assert.equal(canEditWorkspace(unknown), false);
});
