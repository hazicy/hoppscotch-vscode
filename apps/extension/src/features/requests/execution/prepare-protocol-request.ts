import type * as vscode from "vscode";
import type { RequestPanelCommand } from "@onapi/shared/contracts/request-panel";
import { createRequestExecutionContext } from "./execution-context";

type Executable = Extract<RequestPanelCommand, { action: "grpc_write" }>;
export function prepareProtocolRequest(
  message: Executable,
  context: vscode.ExtensionContext,
  systemProxy: string,
) {
  const snapshot = createRequestExecutionContext(
    context,
    message.data.id,
    systemProxy,
  );
  const resolved = {
    ...message,
    data: { ...snapshot.resolve(message.data), id: message.data.id },
  } as Executable;
  return { message: resolved, network: snapshot.network };
}
