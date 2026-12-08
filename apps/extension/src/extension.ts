import { registerEnvironmentTree } from "./features/environment/environment-tree";
import { registerEditors } from "./app/editors";
import * as vscode from "vscode";
import "./platform/locale/index";
import { openRequestEditor } from "./features/requests/request-editor";
import { createImportDataPanel } from "./features/import/import-data-panel";
import { createEnvironmentPanel } from "./features/environment/environment-panel";
import { openFolderTestEditor } from "./features/testing/folder-test-editor";
import { openTestReportEditor } from "./features/testing/test-report-editor";
import { exportProject } from "./features/export/export-flow";
import { onThemeChange, onFontSizeChange } from "./platform/theme";
import { initializePlugin } from "./app/initialize";
import { restartServer, startDocsServer } from "./features/documentation";
import { createShareListPanel } from "./features/sharing/share-list-panel";
import { isNumber } from "lodash-es";
import { handleMessage } from "./features/sidebar/sidebar-handler";
import type { WorkspaceGroup } from "@onapi/shared/project/types/workspace";
import { registerSidebarTree } from "./features/sidebar/register";

import {
  clearHoppscotchSession,
  getHoppscotchSession,
  HoppscotchGraphQLClient,
  HoppscotchStore,
  loginWithHoppscotchDeviceFlow,
  registerHoppscotchStatusBar,
  syncActiveHoppscotchWorkspace,
  syncHoppscotchWorkspaces,
} from "./platform/hoppscotch";
let store: HoppscotchStore | undefined;

export async function activate(context: vscode.ExtensionContext) {
  store = new HoppscotchStore(context);
  await store.start();
  // Views must register immediately; Hoppscotch cloud sync populates them.
  registerSidebarTree(context);
  registerEnvironmentTree(context);
  registerEditors(context);
  registerHoppscotchStatusBar(context);
  try {
    await initializePlugin(context);
    void syncHoppscotchWorkspaces(context).catch((err) => {
      console.warn("Hoppscotch initial sync skipped:", err);
    });
  } catch (error) {
    void vscode.window.showErrorMessage(String(error));
  }

  // Read user's saved enableFeature configuration value
  const config = vscode.workspace.getConfiguration("onapi");
  const documentServicePort = config.get<number>("documentServicePort", 3000);

  // Start local document sharing service
  startDocsServer(context, documentServicePort);

  vscode.workspace.onDidChangeConfiguration((event) => {
    // Monitor theme changes
    if (event.affectsConfiguration("workbench.colorTheme")) {
      onThemeChange();
    }
    // Monitor font size changes
    if (
      event.affectsConfiguration("editor.fontSize") ||
      event.affectsConfiguration("editor.fontFamily")
    ) {
      onFontSizeChange(context);
    }
    // Monitor document service port changes
    if (event.affectsConfiguration("onapi.documentServicePort")) {
      const newConfig = vscode.workspace.getConfiguration("onapi");
      const newdocumentServicePort = newConfig.get<number>(
        "documentServicePort",
        3000,
      );
      if (isNumber(newdocumentServicePort)) {
        restartServer(context, newdocumentServicePort);
      }
    }
  });

  // Register editor Webview
  context.subscriptions.push(
    vscode.commands.registerCommand("onapi.switchWorkspace", async () => {
      const zh = vscode.env.language.startsWith("zh");
      if (!(await getHoppscotchSession(context))) {
        return vscode.commands.executeCommand("onapi.hoppscotch.login");
      }
      const userConfig = context.globalState.get<{
        currentProject?: { project_id: string };
        teamProjectList?: WorkspaceGroup[];
      }>("userConfig");
      const items = (userConfig?.teamProjectList ?? []).flatMap((team) =>
        (team.project ?? []).map((project) => ({
          label: project.name,
          description: team.name,
          picked: project.project_id === userConfig?.currentProject?.project_id,
          team,
          project,
        })),
      );
      const selected = await vscode.window.showQuickPick(items, {
        title: zh ? "切换 Hoppscotch 工作区" : "Switch Hoppscotch Workspace",
        matchOnDescription: true,
      });
      if (
        !selected ||
        selected.project.project_id === userConfig?.currentProject?.project_id
      ) {
        return;
      }
      try {
        const loaded = await vscode.window.withProgress(
          {
            location: vscode.ProgressLocation.Notification,
            title: zh
              ? "正在同步 Hoppscotch 工作区"
              : "Syncing Hoppscotch workspace",
          },
          () =>
            syncActiveHoppscotchWorkspace(context, selected.project.project_id),
        );
        if (loaded) {
          await handleMessage(
            { action: "switchProject", data: selected },
            context,
          );
        }
      } catch (error) {
        void vscode.window.showErrorMessage(
          error instanceof Error ? error.message : String(error),
        );
      }
    }),
  );

  // Register editor Webview
  context.subscriptions.push(
    vscode.commands.registerCommand(
      "openTabPanel",
      (data, openHandledAt?: number) => {
        return openRequestEditor(data, context, openHandledAt);
      },
    ),
  );

  // Register Import Data Webview
  context.subscriptions.push(
    vscode.commands.registerCommand("openImportDataPanel", (data) => {
      return createImportDataPanel(data, context);
    }),
  );

  // Register Export Data Webview
  context.subscriptions.push(
    vscode.commands.registerCommand("openExportDataPanel", (data) => {
      return exportProject(data, context);
    }),
  );

  // Register global environment Webview
  context.subscriptions.push(
    vscode.commands.registerCommand("onapi.openEnv", (data) => {
      createEnvironmentPanel(data, context);
    }),
  );

  // Share list page
  context.subscriptions.push(
    vscode.commands.registerCommand("onapi.shareList", () => {
      createShareListPanel(context);
    }),
  );

  // Folder test page
  context.subscriptions.push(
    vscode.commands.registerCommand("onapi.folderTest", (data, option) => {
      return openFolderTestEditor(data, context, option);
    }),
  );

  // Folder test page
  context.subscriptions.push(
    vscode.commands.registerCommand("onapi.folderTestReportData", (data) => {
      return openTestReportEditor(data, context);
    }),
  );

  // Contact us
  context.subscriptions.push(
    vscode.commands.registerCommand("onapi.openExtenisonSettings", () => {
      // Jump directly to plugin settings page
      vscode.commands.executeCommand(
        "workbench.action.openSettings",
        `@ext:${context.extension.id}`,
      );
    }),
  );

  // Hoppscotch Cloud / Self-hosted authentication & workspace sync commands
  const hoppscotchClient = new HoppscotchGraphQLClient(context);
  context.subscriptions.push(
    vscode.commands.registerCommand("onapi.hoppscotch.login", async () => {
      try {
        await vscode.window.withProgress(
          {
            location: vscode.ProgressLocation.Notification,
            title: "Waiting for Hoppscotch browser login...",
            cancellable: false,
          },
          async () => {
            await loginWithHoppscotchDeviceFlow(context);
            await syncHoppscotchWorkspaces(context);
          },
        );
        const me = await hoppscotchClient.getMe();
        void vscode.window.showInformationMessage(
          `Signed in to Hoppscotch${me?.email ? ` as ${me.email}` : ""} and synced workspaces.`,
        );
      } catch (error) {
        void vscode.window.showErrorMessage(
          `Hoppscotch login failed: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }),
    vscode.commands.registerCommand("onapi.hoppscotch.logout", async () => {
      await clearHoppscotchSession(context);
      await context.globalState.update("userConfig", undefined);
      store?.clear();
      void vscode.window.showInformationMessage("Signed out of Hoppscotch.");
    }),
    vscode.commands.registerCommand(
      "onapi.hoppscotch.fetchWorkspaces",
      async () => {
        try {
          const refreshed = await vscode.window.withProgress(
            {
              location: vscode.ProgressLocation.Notification,
              title: "Syncing Hoppscotch workspaces...",
            },
            () => syncHoppscotchWorkspaces(context),
          );
          void vscode.window.showInformationMessage(
            refreshed
              ? "Hoppscotch workspaces synced."
              : "Sign in to Hoppscotch to sync workspaces.",
          );
        } catch (error) {
          void vscode.window.showErrorMessage(
            `Failed to sync Hoppscotch workspaces: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      },
    ),
  );
}

// This method is called when your extension is deactivated
export async function deactivate() {
  await store?.flush();
}
