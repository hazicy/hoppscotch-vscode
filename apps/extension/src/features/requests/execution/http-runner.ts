import {
  executionScopeFor,
  disposeExecutionOwner,
} from "../../../platform/execution/owners";
import { HttpAdapter, type HttpRunPlan } from "@onapi/runtime/http/adapter";
import type { ExecutionEnvelope } from "@onapi/contracts";
import { executionService } from "../../../platform/execution/service";
import { randomUUID } from "node:crypto";
import {
  createDefaultHttpConfig,
  type HttpRequestItem,
  type HttpProjectConfig,
  type EnvironmentScope,
} from "@onapi/domain";
import {
  getCurrentProjectConfig,
  getProjectWorkspace,
  getProjectConfig,
} from "../../../platform/storage/project-config";
import { getApiListName } from "../request-storage";
import { setRequestResult } from "../request-status";
import { mapEditorRequest } from "../../../platform/hoppscotch/mapper";
import { networkFromSettings } from "../../../platform/execution/network-settings";
import * as vscode from "vscode";

export function stopWorker(owner: object, executionId?: string) {
  const execution = executionScopeFor(owner).get("http");
  if (execution && (!executionId || execution.sessionId === executionId)) {
    void execution.cancel();
    execution.finish();
  }
}
export function reserveHttpExecution(
  owner: object,
  executionId: string,
  context: vscode.ExtensionContext,
) {
  executionScopeFor(owner, context).reserve("http", executionId);
}

export function getHttpProjectConfig(
  context: vscode.ExtensionContext,
): HttpProjectConfig {
  return getCurrentProjectConfig(context).http || createDefaultHttpConfig();
}
interface HttpRunOptions {
  entrypoint?: { execute: string };
  environment?: EnvironmentScope;
  iterationCount?: number;
  data?: Array<Record<string, string>>;
  delay?: { item: number };
}

export function runCollection(
  requests: HttpRunPlan["requests"],
  options: HttpRunOptions,
  context: vscode.ExtensionContext,
  emit: (event: ExecutionEnvelope) => void,
  owner?: object,
  executionId?: string,
) {
  const ephemeral = !owner;
  owner ??= {};
  if (
    executionId &&
    executionScopeFor(owner).get("http")?.sessionId !== executionId
  ) {
    return Promise.resolve();
  }
  if (!executionId) {
    stopWorker(owner);
  }

  const statusWorkspace = getApiListName(context);
  const workspace = getProjectWorkspace(context);
  const settings =
    getProjectConfig(context, workspace).http || createDefaultHttpConfig();
  const environment = settings.environments.find(
    (scope) => scope.id === settings.activeEnvironment,
  );
  const executionOptions: HttpRunOptions & HttpProjectConfig["options"] =
    structuredClone({
      ...settings.options,
      environment,
      ...options,
    });
  const execution = new HttpAdapter(
    new URL("./runtime/sandbox/worker.mjs", import.meta.url),
  );
  const plan = createRunPlan(
    requests,
    settings.collection.variable ?? [],
    executionOptions,
    context,
  );
  const scope = executionScopeFor(owner, context);
  const session = executionId
    ? scope.get("http")!
    : scope.reserve("http", randomUUID());
  session.targetId = options?.entrypoint?.execute;
  return session
    .execute(executionService, execution, plan, (envelope) => {
      emit(envelope);
      const payload = envelope.event;
      if (!("native" in payload)) {
        return;
      }
      const event = payload.native;
      if (event.type === "request" && !session.cancelled) {
        setRequestResult(
          statusWorkspace,
          (event.item as { id: string }).id,
          event.response,
          event.error,
        );
      }
    })
    .finally(async () => {
      if (ephemeral) {
        await disposeExecutionOwner(owner!);
      }
    });
}
function createRunPlan(
  requests: HttpRunPlan["requests"],
  collectionVariables: NonNullable<HttpProjectConfig["collection"]["variable"]>,
  options: HttpRunOptions & HttpProjectConfig["options"],
  context: vscode.ExtensionContext,
): HttpRunPlan {
  const variables: HttpRunPlan["variables"] = Object.fromEntries(
    [
      ...(options.globals.values ?? []),
      ...collectionVariables,
      ...(options.environment?.values ?? []),
    ]
      .filter((variable) => !variable.disabled)
      .map((variable) => [String(variable.key), String(variable.value ?? "")]),
  );
  return {
    requests,
    variables,
    iterations: options.iterationCount,
    iterationVariables: options.data,
    delayMs: options.delay?.item,
    timeoutMs: options.timeout?.request,
    rejectUnauthorized: options.requester?.strictSSL !== false,
    network: networkFromSettings(
      context.globalState.get("systemConfig") || {},
      vscode.workspace.getConfiguration("http").get<string>("proxy", ""),
    ),
  };
}

export const sendApi = (
  data: HttpRequestItem,
  context: vscode.ExtensionContext,
  emit: (event: ExecutionEnvelope) => void,
  owner?: object,
  executionId?: string,
) => {
  if (
    executionId &&
    (!owner || executionScopeFor(owner).get("http")?.sessionId !== executionId)
  ) {
    return Promise.resolve();
  }
  return runCollection(
    [
      {
        id: data.id,
        request: mapEditorRequest(data),
      },
    ],
    { entrypoint: { execute: data.id } },
    context,
    emit,
    owner,
    executionId,
  );
};
// HAR is an export format. The input here is already a native SDK Request.
export async function getResolvedCodeRequest(
  data: Pick<HttpRequestItem, "request">,
  context: vscode.ExtensionContext,
) {
  const { default: sdk } = await import("postman-collection");
  const settings = getHttpProjectConfig(context);
  const env = settings.environments.find(
    (scope) => scope.id === settings.activeEnvironment,
  );
  const variables = [
    env?.values || [],
    settings.collection.variable || [],
    settings.options.globals.values || [],
  ].map(
    (values) =>
      new sdk.VariableList(
        new sdk.Property({}),
        values.map((value) => new sdk.Variable(value)),
      ),
  );
  const resolved = sdk.Property.replaceSubstitutionsIn(
    data.request,
    variables,
    false,
  );
  const { auth } = resolved;
  const authType = auth?.type;
  // The SDK supports extension auth types that its published TS definitions omit.
  // Its string-based use() API accepts those types without widening our model.
  if (authType === "jwt" || authType === "asap") {
    const request = new sdk.Request({
      ...resolved,
      auth: { ...auth, type: undefined },
    });
    request.auth?.use(
      authType,
      new sdk.VariableList(
        new sdk.Property({}),
        (auth?.[authType] || []).map((value) => new sdk.Variable(value)),
      ),
    );
    return request;
  }
  return new sdk.Request({
    ...resolved,
    auth: auth ? { ...auth, type: authType } : undefined,
  });
}

export async function getCodeHarRequest(
  data: Pick<HttpRequestItem, "request">,
  context: vscode.ExtensionContext,
) {
  const request = await getResolvedCodeRequest(data, context);
  const body = request.body;
  const graphql = body?.mode === "graphql" ? body.graphql : undefined;
  return {
    log: {
      version: "1.2",
      creator: { name: "onapi", version: "1" },
      entries: [
        {
          request: {
            method: request.method,
            url: request.url.toString(),
            httpVersion: "HTTP/1.1",
            headers: request.headers.toJSON().map((header: any) => ({
              name: header.key,
              value: header.value,
            })),
            queryString: request.url.query
              .toJSON()
              .map((item: any) => ({ name: item.key, value: item.value })),
            cookies: [],
            headersSize: -1,
            bodySize: -1,
            ...(body
              ? {
                  postData: {
                    mimeType:
                      request.headers.get("content-type") ||
                      (graphql ? "application/json" : "text/plain"),
                    ...(graphql
                      ? {
                          text: JSON.stringify({
                            query: graphql.query || "",
                            variables:
                              typeof graphql.variables === "string"
                                ? JSON.parse(graphql.variables || "{}")
                                : graphql.variables || {},
                          }),
                        }
                      : body.mode === "raw"
                        ? { text: body.raw }
                        : {
                            params: (
                              (body as any)[body.mode]?.toJSON?.() || []
                            ).map((item: any) => ({
                              name: item.key,
                              value: item.value,
                              fileName: item.src,
                            })),
                          }),
                  },
                }
              : {}),
          },
        },
      ],
    },
  };
}
