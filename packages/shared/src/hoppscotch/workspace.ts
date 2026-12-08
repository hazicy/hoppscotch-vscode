export type HoppscotchWorkspaceKind = "personal" | "team";

export type HoppscotchMemberRole = "OWNER" | "EDITOR" | "VIEWER";

export type HoppscotchSyncState =
  | "idle"
  | "syncing"
  | "synced"
  | "offline"
  | "error";

export interface HoppscotchWorkspace {
  id: string;
  name: string;
  kind: HoppscotchWorkspaceKind;
  role: HoppscotchMemberRole;
  teamId?: string;
}

export interface HoppscotchSyncStatus {
  state: HoppscotchSyncState;
  lastSyncedAt?: number;
  error?: string;
  pendingMutations: number;
}

export interface HoppscotchAccountSummary {
  uid: string;
  displayName: string;
  email: string;
  photoUrl?: string;
}

export const PERSONAL_WORKSPACE_ID = "hoppscotch-personal";

export function createPersonalWorkspace(): HoppscotchWorkspace {
  return {
    id: PERSONAL_WORKSPACE_ID,
    name: "Personal",
    kind: "personal",
    role: "OWNER",
  };
}

export function createTeamWorkspace(input: {
  id: string;
  name: string;
  role: string;
}): HoppscotchWorkspace {
  const normalizedRole: HoppscotchMemberRole =
    input.role === "OWNER" || input.role === "EDITOR" || input.role === "VIEWER"
      ? input.role
      : "VIEWER";
  return {
    id: input.id,
    name: input.name,
    kind: "team",
    role: normalizedRole,
    teamId: input.id,
  };
}

export function isPersonalWorkspace(
  workspace: Pick<HoppscotchWorkspace, "id" | "kind"> | undefined,
): boolean {
  if (!workspace) {
    return true;
  }
  return (
    workspace.kind === "personal" ||
    workspace.id === PERSONAL_WORKSPACE_ID ||
    workspace.id === "-1"
  );
}

export function canEditWorkspace(
  workspace: Pick<HoppscotchWorkspace, "kind" | "role"> | undefined,
): boolean {
  if (!workspace || workspace.kind === "personal") {
    return true;
  }
  return workspace.role === "OWNER" || workspace.role === "EDITOR";
}
