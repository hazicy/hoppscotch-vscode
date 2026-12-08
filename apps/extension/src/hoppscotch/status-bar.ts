import * as vscode from "vscode";
import type { HoppscotchSyncStatus } from "@onapi/shared/hoppscotch/workspace";
import {
  getActiveHoppscotchWorkspaceModel,
  getHoppscotchSyncStatus,
  hoppscotchSyncStatusChanged,
} from "./sync";
import { storageChanged } from "../storage/events";

export function formatHoppscotchStatusBar(
  status: HoppscotchSyncStatus,
  workspaceName: string,
  role: string,
): { text: string; tooltip: string } {
  const roleSuffix = role === "VIEWER" ? " (Read-only)" : "";
  const label = `${workspaceName}${roleSuffix}`;

  switch (status.state) {
    case "syncing":
      return {
        text: `$(sync~spin) OnAPI · ${label}`,
        tooltip: `Syncing Hoppscotch workspace "${workspaceName}"...`,
      };
    case "synced":
      return {
        text: `$(cloud) OnAPI · ${label}`,
        tooltip: status.lastSyncedAt
          ? `Hoppscotch workspace "${workspaceName}" synced at ${new Date(status.lastSyncedAt).toLocaleTimeString()}`
          : `Hoppscotch workspace "${workspaceName}" synced`,
      };
    case "offline":
      return {
        text: `$(cloud-offline) OnAPI · ${label}`,
        tooltip: `Offline (${status.pendingMutations} pending changes). Click to switch workspace.`,
      };
    case "error":
      return {
        text: `$(warning) OnAPI · Sync failed`,
        tooltip: status.error
          ? `Hoppscotch sync error: ${status.error}`
          : "Hoppscotch sync failed. Click to switch workspace or retry.",
      };
    default:
      return {
        text: `$(cloud) OnAPI · ${label}`,
        tooltip: `OnAPI · Hoppscotch workspace "${workspaceName}". Click to switch workspace.`,
      };
  }
}

export function registerHoppscotchStatusBar(
  context: vscode.ExtensionContext,
): vscode.Disposable {
  if (typeof vscode.window?.createStatusBarItem !== "function") {
    return { dispose() {} };
  }
  const item = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Left,
    100,
  );
  item.command = "onapi.switchWorkspace";

  const render = (status: HoppscotchSyncStatus = getHoppscotchSyncStatus()) => {
    const workspace = getActiveHoppscotchWorkspaceModel(context);
    const formatted = formatHoppscotchStatusBar(
      status,
      workspace.name,
      workspace.role,
    );
    item.text = formatted.text;
    item.tooltip = formatted.tooltip;
    item.show();
  };

  render();

  const statusSub = hoppscotchSyncStatusChanged.event((status) => {
    render(status);
  });
  const storageSub = storageChanged.event((key) => {
    if (key === "userConfig") {
      render();
    }
  });

  const disposable = {
    dispose() {
      statusSub.dispose();
      storageSub.dispose();
      item.dispose();
    },
  };
  context.subscriptions.push(disposable);
  return disposable;
}
