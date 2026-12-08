import * as vscode from "vscode";
import {
  PERSONAL_WORKSPACE_ID,
  canEditWorkspace,
  createPersonalWorkspace,
  type HoppscotchWorkspace,
} from "@onapi/shared/hoppscotch/workspace";
import type { EditorRecord } from "@onapi/shared/requests/record";
import type { EnvironmentScope } from "@onapi/shared";

export type WorkspaceState =
  | { status: "signed-out" }
  | {
      status: "syncing";
      workspace: HoppscotchWorkspace;
      collections: EditorRecord[];
      environments: EnvironmentScope[];
    }
  | {
      status: "ready";
      workspace: HoppscotchWorkspace;
      collections: EditorRecord[];
      environments: EnvironmentScope[];
      lastSyncedAt: number;
    }
  | {
      status: "error";
      workspace: HoppscotchWorkspace;
      collections: EditorRecord[];
      environments: EnvironmentScope[];
      error: string;
    };

interface WorkspaceSnapshot {
  workspace: HoppscotchWorkspace;
  collections: EditorRecord[];
  environments: EnvironmentScope[];
  savedAt: number;
}

const SNAPSHOT_PREFIX = "onapi:workspace-snapshot:";

function snapshotKey(workspaceId: string): string {
  const normalized =
    !workspaceId || workspaceId === "-1" ? PERSONAL_WORKSPACE_ID : workspaceId;
  return `${SNAPSHOT_PREFIX}${normalized}`;
}

export class WorkspaceStore {
  private state: WorkspaceState = { status: "signed-out" };
  private readonly emitter = new vscode.EventEmitter<WorkspaceState>();
  readonly onDidChangeState = this.emitter.event;

  constructor(private readonly context: vscode.ExtensionContext) {}

  getState(): WorkspaceState {
    return this.state;
  }

  readSnapshot(workspaceId: string): WorkspaceSnapshot | undefined {
    return this.context.globalState.get<WorkspaceSnapshot>(
      snapshotKey(workspaceId),
    );
  }

  async writeSnapshot(snapshot: WorkspaceSnapshot): Promise<void> {
    await this.context.globalState.update(
      snapshotKey(snapshot.workspace.id),
      snapshot,
    );
  }

  /** Hydrate immediately from local snapshot (SWR) so the sidebar renders in 0ms. */
  beginSync(workspace: HoppscotchWorkspace = createPersonalWorkspace()): void {
    const cached = this.readSnapshot(workspace.id);
    this.transition({
      status: "syncing",
      workspace,
      collections: cached?.collections ?? [],
      environments: cached?.environments ?? [],
    });
  }

  async markReady(
    workspace: HoppscotchWorkspace,
    collections: EditorRecord[],
    environments: EnvironmentScope[],
  ): Promise<void> {
    const now = Date.now();
    await this.writeSnapshot({
      workspace,
      collections,
      environments,
      savedAt: now,
    });
    this.transition({
      status: "ready",
      workspace,
      collections,
      environments,
      lastSyncedAt: now,
    });
  }

  markError(workspace: HoppscotchWorkspace, error: unknown): void {
    const cached = this.readSnapshot(workspace.id);
    const prev =
      this.state.status !== "signed-out" ? this.state : undefined;
    this.transition({
      status: "error",
      workspace,
      collections: prev?.collections ?? cached?.collections ?? [],
      environments: prev?.environments ?? cached?.environments ?? [],
      error: error instanceof Error ? error.message : String(error),
    });
  }

  markSignedOut(): void {
    this.transition({ status: "signed-out" });
  }

  private transition(next: WorkspaceState): void {
    this.state = next;
    this.syncContextKeys(next);
    this.emitter.fire(next);
  }

  private syncContextKeys(state: WorkspaceState): void {
    if (typeof vscode.commands?.executeCommand !== "function") {
      return;
    }
    const authState =
      state.status === "signed-out" ? "signed-out" : "signed-in";
    const canEdit =
      state.status === "signed-out" ? false : canEditWorkspace(state.workspace);
    void vscode.commands.executeCommand(
      "setContext",
      "onapi.authState",
      authState,
    );
    void vscode.commands.executeCommand(
      "setContext",
      "onapi.syncState",
      state.status,
    );
    void vscode.commands.executeCommand("setContext", "onapi.canEdit", canEdit);
  }

  dispose(): void {
    this.emitter.dispose();
  }
}

const stores = new WeakMap<vscode.ExtensionContext, WorkspaceStore>();

export function getWorkspaceStore(
  context: vscode.ExtensionContext,
): WorkspaceStore {
  let store = stores.get(context);
  if (!store) {
    store = new WorkspaceStore(context);
    stores.set(context, store);
  }
  return store;
}
