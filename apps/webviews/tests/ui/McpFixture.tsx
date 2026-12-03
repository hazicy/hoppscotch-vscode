import { useState } from "react";
import McpDebug from "@/features/requests/protocols/mcp/McpDebug";
import {
  mcpEditorRecordSchema,
  type McpEditorRecord,
} from "@onapi/domain/requests/record";
import { sendRequestPanelMessage } from "@/shared/bridge/request-panel";

export default function McpFixture() {
  const initial = {
    id: "mcp-fixture",
    parentId: "0",
    name: "Test",
    kind: "mcp",
    url: "http://localhost/v1",
  };
  const [data, setData] = useState<McpEditorRecord>(() => mcpEditorRecordSchema.parse(initial));
  const [snapshot, setSnapshot] = useState(data);
  window.vscode = {
    postMessage: (message: unknown) => {
      (window as any).mcpMessages ??= [];
      (window as any).mcpMessages.push(message);
    },
  } as typeof window.vscode;
  return (
    <div style={{ height: "100vh" }}>
      <button onClick={() => setSnapshot(data)}>Checkpoint</button>
      <button onClick={() => setData(snapshot)}>Revert document</button>
      <button
        onClick={() => sendRequestPanelMessage({ action: "saveApiData", data })}
      >
        Native save
      </button>
      <McpDebug apisData={data} onApisDataChange={setData} />
    </div>
  );
}
