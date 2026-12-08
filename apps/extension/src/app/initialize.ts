import type * as vscode from "vscode";
import { getVscodeFontFamily, getVscodeFontSize } from "../platform/host-utils";

export async function initializePlugin(context: vscode.ExtensionContext) {
  await context.globalState.update("systemConfig", {
    ...context.globalState.get("systemConfig", {}),
    font_size: getVscodeFontSize(),
    font_family: getVscodeFontFamily(),
  });
}
