import * as vscode from "vscode";
import {
  createRpcServer,
  type RequestPanelRpcSchema,
} from "@onapi/shared/contracts/rpc";
import { inspectVariableReference } from "@onapi/shared/variables/inspect";
import {
  getCodeHarRequest,
  getResolvedCodeRequest,
} from "./execution/http-runner";
import {
  generateRequestCode,
  getCodeLanguages,
  selectCodeLanguage,
} from "./code-generation";
import { getHoppscotchSyncStatus } from "../../hoppscotch/sync";
import { getCurrentProjectConfig } from "../../storage/project-config";
import { copyTextToClipboard } from "../../platform/host-utils";

export function createRequestPanelRpcHandler(
  context: vscode.ExtensionContext,
  panel: vscode.WebviewPanel,
) {
  return createRpcServer<RequestPanelRpcSchema>(
    {
      generateCode: async ({ apiData, language, variant }) => {
        const languages = getCodeLanguages();
        const selected = selectCodeLanguage(language, variant);
        const resolved = await getResolvedCodeRequest(apiData, context);
        const code = await generateRequestCode(
          resolved,
          selected.language,
          selected.variant,
        );
        return {
          code,
          language: selected.language,
          variant: selected.variant,
          syntax: selected.syntax,
          languages,
        };
      },
      getCodeHar: async ({ apiData }) => {
        return getCodeHarRequest(apiData, context);
      },
      copyAsCurl: async ({ apiData }) => {
        const resolved = await getResolvedCodeRequest(apiData, context);
        const curl = await generateRequestCode(resolved, "curl", "cURL");
        copyTextToClipboard(curl);
        return { copied: true };
      },
      getSyncStatus: () => getHoppscotchSyncStatus(),
      inspectVariable: ({ name }) => {
        const config = getCurrentProjectConfig(context);
        const http = config.http;
        const activeEnv = http?.environments?.find(
          (env) => env.id === http.activeEnvironment,
        );
        return inspectVariableReference(name, {
          environment: activeEnv?.values || [],
          collection: http?.collection?.variable || [],
          global: http?.options?.globals?.values || [],
        });
      },
    },
    async (envelope) => {
      await panel.webview.postMessage(envelope);
    },
  );
}
