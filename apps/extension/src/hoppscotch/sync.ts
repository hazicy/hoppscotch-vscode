import * as vscode from "vscode";
import {
  PERSONAL_WORKSPACE_ID,
  canEditWorkspace,
  createPersonalWorkspace,
  createTeamWorkspace,
  type HoppscotchSyncStatus,
  type HoppscotchWorkspace,
} from "@onapi/shared/hoppscotch/workspace";
import { DEFAULT_PROJECT } from "@onapi/shared/project/constants/project";
import type {
  Workspace,
  WorkspaceGroup,
} from "@onapi/shared/project/types/workspace";
import { hoppscotchStores } from "./store";
import { getWorkspaceStore } from "./workspace-store";
import { storageChanged } from "../storage/events";
import {
  getProjectConfig,
  getProjectWorkspace,
  saveProjectConfig,
} from "../storage/project-config";
import { getHoppscotchSession } from "./auth";
import { HoppscotchGraphQLClient } from "./client";
import {
  mapEnvironmentScopeToHoppscotchVariablesJson,
  mapHoppscotchEnvironmentsToScopes,
} from "./mapper";

export const HOPPSCOTCH_PERSONAL_PROJECT_ID = PERSONAL_WORKSPACE_ID;
export const HOPPSCOTCH_TEAM_GROUP_ID = "hoppscotch-workspaces";

let currentSyncStatus: HoppscotchSyncStatus = {
  state: "idle",
  pendingMutations: 0,
};

export const hoppscotchSyncStatusChanged =
  new vscode.EventEmitter<HoppscotchSyncStatus>();

export function getHoppscotchSyncStatus(): HoppscotchSyncStatus {
  return { ...currentSyncStatus };
}

function updateSyncStatus(patch: Partial<HoppscotchSyncStatus>) {
  currentSyncStatus = {
    ...currentSyncStatus,
    ...patch,
  };
  hoppscotchSyncStatusChanged.fire(getHoppscotchSyncStatus());
}

export function getActiveHoppscotchWorkspaceModel(
  context: vscode.ExtensionContext,
): HoppscotchWorkspace {
  const workspaces =
    context.globalState.get<HoppscotchWorkspace[]>("hoppscotchWorkspaces") ??
    [];
  const userConfig: Record<string, any> =
    context.globalState.get("userConfig") || {};
  const projectId: string =
    userConfig?.currentProject?.project_id || HOPPSCOTCH_PERSONAL_PROJECT_ID;
  return (
    workspaces.find((item) => item.id === projectId) ??
    createPersonalWorkspace()
  );
}

function getActiveHoppscotchWorkspace(context: vscode.ExtensionContext): {
  isPersonal: boolean;
  teamId?: string;
} {
  const userConfig: Record<string, any> =
    context.globalState.get("userConfig") || {};
  const projectId: string =
    userConfig?.currentProject?.project_id || HOPPSCOTCH_PERSONAL_PROJECT_ID;
  if (projectId === HOPPSCOTCH_PERSONAL_PROJECT_ID || projectId === "-1") {
    return { isPersonal: true };
  }
  return { isPersonal: false, teamId: projectId };
}

export async function syncHoppscotchWorkspaces(
  context: vscode.ExtensionContext,
): Promise<boolean> {
  const session = await getHoppscotchSession(context);
  if (!session?.accessToken) {
    return false;
  }

  const client = new HoppscotchGraphQLClient(context);
  const [me, teams] = await Promise.all([client.getMe(), client.getMyTeams()]);

  const hoppWorkspaces: HoppscotchWorkspace[] = [
    createPersonalWorkspace(),
    ...teams.map((team) =>
      createTeamWorkspace({
        id: team.id,
        name: team.name,
        role: team.myRole,
      }),
    ),
  ];

  const personalWorkspace: Workspace = {
    ...DEFAULT_PROJECT,
    project_id: HOPPSCOTCH_PERSONAL_PROJECT_ID,
    team_id: HOPPSCOTCH_TEAM_GROUP_ID,
    name: "Personal",
  };

  const teamWorkspaces: Workspace[] = teams.map((team) => ({
    ...DEFAULT_PROJECT,
    project_id: team.id,
    team_id: HOPPSCOTCH_TEAM_GROUP_ID,
    name: `${team.name} (${team.myRole})`,
  }));

  const allProjects = [personalWorkspace, ...teamWorkspaces];
  const group: WorkspaceGroup = {
    team_id: HOPPSCOTCH_TEAM_GROUP_ID,
    name: "Hoppscotch",
    project: allProjects,
  };

  const prevUserConfig: Record<string, any> =
    context.globalState.get("userConfig") || {};
  const prevProjectId = prevUserConfig?.currentProject?.project_id;
  const activeProject =
    allProjects.find((p) => p.project_id === prevProjectId) ||
    personalWorkspace;

  await context.globalState.update("hoppscotchWorkspaces", hoppWorkspaces);
  await context.globalState.update("userConfig", {
    ...prevUserConfig,
    userInfo: me
      ? {
          uid: me.uid,
          name: me.displayName || me.email || me.uid,
          email: me.email || "",
        }
      : prevUserConfig.userInfo,
    teamProjectList: [group],
    currentTeam: group,
    currentProject: activeProject,
  });

  await syncActiveHoppscotchWorkspace(context);
  return true;
}

export async function syncActiveHoppscotchWorkspace(
  context: vscode.ExtensionContext,
  projectId?: string,
): Promise<boolean> {
  const workspaceStore = getWorkspaceStore(context);
  const session = await getHoppscotchSession(context);
  if (!session?.accessToken) {
    workspaceStore.markSignedOut();
    return false;
  }

  const workspace = getProjectWorkspace(context);
  workspace.projectId = projectId ?? workspace.projectId;
  const activeModel = getActiveHoppscotchWorkspaceModel(context);
  workspaceStore.beginSync(activeModel);
  const teamId =
    workspace.projectId === HOPPSCOTCH_PERSONAL_PROJECT_ID ||
    workspace.projectId === "-1"
      ? undefined
      : workspace.projectId;
  const client = new HoppscotchGraphQLClient(context);

  const store = hoppscotchStores.get(context);
  if (!store) {
    throw new Error("Hoppscotch store is unavailable");
  }
  const listKey = `apiList:${workspace.projectId}`;
  const snapshot = workspaceStore.readSnapshot(activeModel.id);
  if (snapshot?.collections?.length && store.get(listKey, []).length === 0) {
    store.set(listKey, snapshot.collections);
    storageChanged.fire("apiList");
  }
  updateSyncStatus({ state: "syncing", error: undefined });
  let loaded: boolean;
  let envs: import("./types").HoppscotchEnvironment[];
  try {
    [loaded, envs] = await Promise.all([
      store.refreshCollections(listKey),
      teamId ? client.getTeamEnvironments(teamId) : client.getUserEnvironments(),
    ]);
  } catch (error) {
    workspaceStore.markError(activeModel, error);
    updateSyncStatus({
      state: "error",
      error: error instanceof Error ? error.message : String(error),
    });
    throw error;
  }
  if (!loaded || !(await getHoppscotchSession(context))) {
    workspaceStore.markSignedOut();
    updateSyncStatus({ state: "idle" });
    return false;
  }
  const environments = mapHoppscotchEnvironmentsToScopes(envs);
  const currentConfig = getProjectConfig(context, workspace);
  const prevActiveEnvId = currentConfig.http?.activeEnvironment || "";
  const activeEnvironment = environments.some((e) => e.id === prevActiveEnvId)
    ? prevActiveEnvId
    : environments[0]?.id || "";

  await saveProjectConfig(context, workspace, {
    ...currentConfig,
    http: {
      ...(currentConfig.http || {}),
      environments,
      activeEnvironment,
    },
  });

  await workspaceStore.markReady(
    activeModel,
    store.get(listKey, []),
    environments,
  );
  updateSyncStatus({
    state: "synced",
    lastSyncedAt: Date.now(),
    error: undefined,
  });
  storageChanged.fire("apiList");
  storageChanged.fire("userConfig");
  return true;
}

export async function hoppscotchSyncEnvironments(
  context: vscode.ExtensionContext,
  prevEnvs: import("@onapi/shared").EnvironmentScope[],
  nextEnvs: import("@onapi/shared").EnvironmentScope[],
): Promise<import("@onapi/shared").EnvironmentScope[]> {
  if (JSON.stringify(prevEnvs) === JSON.stringify(nextEnvs)) {
    return nextEnvs;
  }
  if (!(await getHoppscotchSession(context))) {
    throw new Error("Sign in to Hoppscotch to save environments");
  }
  const activeWorkspace = getActiveHoppscotchWorkspaceModel(context);
  if (!canEditWorkspace(activeWorkspace)) {
    throw new Error(
      `Read-only workspace (${activeWorkspace.role}): cannot modify environments`,
    );
  }
  const client = new HoppscotchGraphQLClient(context);
  const { isPersonal, teamId } = getActiveHoppscotchWorkspace(context);

  const prevById = new Map(prevEnvs.map((e) => [e.id, e]));
  const nextById = new Map(nextEnvs.map((e) => [e.id, e]));

  for (const prev of prevEnvs) {
    if (!nextById.has(prev.id)) {
      if (isPersonal) {
        await client.deleteUserEnvironment(prev.id);
      } else {
        await client.deleteTeamEnvironment(prev.id);
      }
    }
  }

  const saved = [];
  for (const next of nextEnvs) {
    const varsJson = mapEnvironmentScopeToHoppscotchVariablesJson(next);
    const existing = prevById.get(next.id);
    if (!existing) {
      const created = isPersonal
        ? await client.createUserEnvironment(next.name, varsJson)
        : await client.createTeamEnvironment(teamId!, next.name, varsJson);
      saved.push({ ...next, id: created.id });
      continue;
    }
    if (
      existing.name !== next.name ||
      mapEnvironmentScopeToHoppscotchVariablesJson(existing) !== varsJson
    ) {
      if (isPersonal) {
        await client.updateUserEnvironment(next.id, next.name, varsJson);
      } else {
        await client.updateTeamEnvironment(next.id, next.name, varsJson);
      }
    }
    saved.push(next);
  }
  return saved;
}
