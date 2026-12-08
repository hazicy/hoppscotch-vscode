import type * as vscode from "vscode";
import { repositories } from "../storage/index";
import { storageChanged } from "../storage/events";
import type { EditorRecord } from "@onapi/shared/requests/record";
import { HoppscotchGraphQLClient } from "./client";
import {
  isCollectionRecord,
  readCollections,
  preserveCollectionIds,
  writeCollections,
} from "./collections";
import { getHoppscotchSession } from "./auth";
import { getWorkspaceStore } from "./workspace-store";
import { PERSONAL_WORKSPACE_ID } from "@onapi/shared/hoppscotch/workspace";

const clone = structuredClone;

export const hoppscotchStores = new WeakMap<
  vscode.ExtensionContext,
  HoppscotchStore
>();

export class HoppscotchStore {
  readonly error: string | undefined = undefined;
  private readonly values = new Map<string, unknown>();
  private readonly client: HoppscotchGraphQLClient;
  private readonly collectionWrites = new Map<string, Promise<unknown>>();
  private generation = 0;

  constructor(private readonly context: vscode.ExtensionContext) {
    this.client = new HoppscotchGraphQLClient(context);
  }

  async start(): Promise<void> {
    repositories.set(this.context, this);
    hoppscotchStores.set(this.context, this);
    const userConfig = this.context.globalState?.get<{
      currentProject?: { project_id?: string };
    }>("userConfig");
    const projectId = userConfig?.currentProject?.project_id;
    const workspaceId =
      projectId && projectId !== "-1" ? projectId : PERSONAL_WORKSPACE_ID;
    const snapshot = getWorkspaceStore(this.context).readSnapshot(workspaceId);
    if (snapshot?.collections?.length) {
      this.values.set(`apiList:${workspaceId}`, clone(snapshot.collections));
      if (!projectId || projectId === "-1") {
        this.values.set("apiList", clone(snapshot.collections));
      }
    }
  }

  async flush(): Promise<void> {
    await Promise.allSettled(this.collectionWrites.values());
  }

  has(key: string): boolean {
    return this.values.has(key);
  }

  get<T = any>(key: string, fallback: T): T {
    if (!this.values.has(key)) {
      return clone(fallback);
    }
    return clone(this.values.get(key) as T);
  }

  async set(key: string, value: unknown): Promise<boolean> {
    this.values.set(key, clone(value));
    storageChanged.fire(key);
    return true;
  }

  async update(key: string, change: (value: any) => any): Promise<boolean> {
    const defaultValue = key.startsWith("apiList") ? [] : {};
    const current = this.get(key, defaultValue);
    const next = change(current);
    this.values.set(key, clone(next));
    storageChanged.fire(key);
    return true;
  }

  refreshCollections(workspace: string) {
    return this.enqueue(workspace, (_, apply, teamId) =>
      readCollections(this.client, teamId).then(apply),
    );
  }

  updateCollections(
    workspace: string,
    change: (rows: EditorRecord[]) => EditorRecord[],
  ) {
    return this.enqueue(workspace, async (current, apply, teamId) => {
      const next = change(clone(current));
      if (JSON.stringify(current) === JSON.stringify(next)) {
        return true;
      }
      try {
        return await apply(
          await writeCollections(
            this.client,
            teamId,
            current.filter(isCollectionRecord),
            next,
          ),
          false,
        );
      } catch (error) {
        // A rejected batch may contain mutations already accepted by the server.
        await readCollections(this.client, teamId)
          .then(apply)
          .catch(() => {});
        throw error;
      }
    });
  }

  private enqueue(
    workspace: string,
    task: (
      current: EditorRecord[],
      apply: (rows: EditorRecord[], reconcile?: boolean) => Promise<boolean>,
      teamId?: string,
    ) => Promise<boolean>,
  ) {
    const generation = this.generation;
    const previous = this.collectionWrites.get(workspace) ?? Promise.resolve();
    const write = previous
      .catch(() => {})
      .then(async () => {
        if (
          generation !== this.generation ||
          !(await getHoppscotchSession(this.context))
        ) {
          throw new Error("Sign in to Hoppscotch to access collections");
        }
        const current = this.get<EditorRecord[]>(workspace, []);
        const id = workspace.slice("apiList:".length);
        const teamId = id && id !== "hoppscotch-personal" ? id : undefined;
        return task(
          current,
          async (rows, reconcile = true) =>
            generation === this.generation &&
            this.set(
              workspace,
              reconcile ? preserveCollectionIds(current, rows) : rows,
            ),
          teamId,
        );
      });
    this.collectionWrites.set(workspace, write);
    const clear = () => {
      if (this.collectionWrites.get(workspace) === write) {
        this.collectionWrites.delete(workspace);
      }
    };
    void write.then(clear, clear);
    return write;
  }

  clear(): void {
    this.generation++;
    this.values.clear();
    storageChanged.fire("apiList");
    storageChanged.fire("userConfig");
  }
}
