import type * as vscode from "vscode";
import type { ExecutionEvent } from "@onapi/shared/contracts";
import { STATUS_CODE } from "@onapi/shared/constants/common";
import type { Settings } from "@onapi/shared/testing/types/common";
import type { EventItem } from "@onapi/shared/testing/types/index";
import { getApiList } from "../requests/request-storage";
import { mapEditorRequest } from "../../platform/hoppscotch/mapper";
import type { HttpRunPlan } from "@onapi/runtime/http/adapter";
import {
  getHttpProjectConfig,
  runCollection,
} from "../requests/execution/http-runner";
import { getFolderTestEvents } from "./folder-test-data";

/** Execute selected requests and forward native events unchanged. */
export async function runFolderTest(
  folderId: string,
  data: { settings: Settings; event_list: EventItem[] },
  context: vscode.ExtensionContext,
  panel: vscode.WebviewPanel,
) {
  const settings = data.settings;
  const selected = new Set(
    data.event_list
      .filter((event) => event.enabled === STATUS_CODE.ENABLE)
      .map((event) => event.event_id),
  );
  const allowed = getFolderTestEvents(folderId, context).filter((event) =>
    selected.has(event.event_id),
  );
  const http = getHttpProjectConfig(context);
  const records = new Map(
    getApiList(context).map((record) => [record.id, record]),
  );
  const requests: HttpRunPlan["requests"] = allowed.flatMap(({ event_id }) => {
    const record = records.get(event_id);
    if (!record || (record.kind !== "api" && record.kind !== "graphql")) {
      return [];
    }
    const native = (
      record as typeof record & {
        hoppscotch?: { native?: HttpRunPlan["requests"][number]["request"] };
      }
    ).hoppscotch?.native;
    return [{ id: record.id, request: native ?? mapEditorRequest(record) }];
  });
  let completed = false;
  const emit = (event: ExecutionEvent) => {
    if (completed) {
      return;
    }
    if (event.type === "done") {
      completed = true;
    }
    panel.webview.postMessage({ action: "folderTestEvent", data: event });
  };
  panel.webview.postMessage({
    action: "folderTestStarted",
    data: {
      environmentName:
        http.environments.find(
          (env) => env.id === (settings.env_id || http.activeEnvironment),
        )?.name || "",
    },
  });
  try {
    if (!requests.length) {
      throw new Error("No HTTP requests selected in this folder");
    }
    await runCollection(
      requests,
      {
        entrypoint: { execute: folderId },
        iterationCount: settings.execute_count || 1,
        delay: { item: settings.interval_time || 0 },
        data: settings.iteration_data || [],
        ...(settings.env_id
          ? {
              environment: http.environments.find(
                (env) => env.id === settings.env_id,
              ),
            }
          : {}),
      },
      context,
      (envelope) => {
        if ("native" in envelope.event) {
          emit(envelope.event.native);
        }
      },
      panel,
    );
    emit({ type: "done" });
  } catch (error) {
    emit({
      type: "done",
      error: {
        message: error instanceof Error ? error.message : String(error),
      },
    });
  }
}
