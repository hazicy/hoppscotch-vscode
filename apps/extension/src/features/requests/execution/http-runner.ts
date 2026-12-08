import {
  executionScopeFor,
  disposeExecutionOwner,
} from "../../../platform/execution/owners";
import { HttpAdapter, type HttpRunPlan } from "@onapi/runtime/http/adapter";
import type { ExecutionEnvelope } from "@onapi/shared/contracts";
import { executionService } from "../../../platform/execution/service";
import { randomUUID } from "node:crypto";
import {
  createDefaultHttpConfig,
  type HttpRequestItem,
  type HttpProjectConfig,
  type EnvironmentScope,
} from "@onapi/shared";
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
function buildVariableMap(
  scopes: Array<Array<{ key?: string; value?: unknown; disabled?: boolean }>>,
): Map<string, string> {
  const map = new Map<string, string>();
  // Iterate from lowest precedence (globals) to highest (environment) so higher precedence wins.
  for (let i = scopes.length - 1; i >= 0; i -= 1) {
    for (const entry of scopes[i] || []) {
      if (!entry?.key || entry.disabled) {
        continue;
      }
      map.set(entry.key, String(entry.value ?? ""));
    }
  }
  return map;
}

function replaceVariablesInValue<T>(value: T, vars: Map<string, string>): T {
  if (typeof value === "string") {
    return value.replace(/\{\{([^{}]+)\}\}/g, (match, rawKey) => {
      const key = String(rawKey).trim();
      return vars.has(key) ? vars.get(key)! : match;
    }) as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => replaceVariablesInValue(item, vars)) as T;
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = replaceVariablesInValue(v, vars);
    }
    return out as T;
  }
  return value;
}

function resolveRequestUrlString(url: HttpRequestItem["request"]["url"]): string {
  if (typeof url === "string") {
    return url;
  }
  if (url && typeof url === "object") {
    if (typeof url.raw === "string" && url.raw) {
      return url.raw;
    }
    const protocol = url.protocol ? `${url.protocol}://` : "";
    const host = Array.isArray(url.host) ? url.host.join(".") : url.host || "";
    const port = url.port ? `:${url.port}` : "";
    const path = Array.isArray(url.path)
      ? `/${url.path.join("/")}`
      : url.path || "";
    return `${protocol}${host}${port}${path}`;
  }
  return "";
}

export async function getResolvedCodeRequest(
  data: Pick<HttpRequestItem, "request">,
  context: vscode.ExtensionContext,
) {
  const settings = getHttpProjectConfig(context);
  const env = settings.environments.find(
    (scope) => scope.id === settings.activeEnvironment,
  );
  const vars = buildVariableMap([
    env?.values || [],
    settings.collection.variable || [],
    settings.options.globals.values || [],
  ]);
  return replaceVariablesInValue(data.request, vars);
}

export async function getCodeHarRequest(
  data: Pick<HttpRequestItem, "request">,
  context: vscode.ExtensionContext,
) {
  const request = await getResolvedCodeRequest(data, context);
  const body = request.body;
  const graphql = body?.mode === "graphql" ? body.graphql : undefined;
  const headers = Array.isArray(request.header)
    ? request.header
        .filter((header: any) => header && !header.disabled && header.key)
        .map((header: any) => ({
          name: String(header.key),
          value: String(header.value ?? ""),
        }))
    : [];
  const contentType = headers.find(
    (h) => h.name.toLowerCase() === "content-type",
  )?.value;
  const queryList =
    typeof request.url === "object" && Array.isArray(request.url?.query)
      ? request.url.query
          .filter((item: any) => item && !item.disabled && item.key)
          .map((item: any) => ({
            name: String(item.key),
            value: String(item.value ?? ""),
          }))
      : [];
  return {
    log: {
      version: "1.2",
      creator: { name: "onapi", version: "1" },
      entries: [
        {
          request: {
            method: request.method,
            url: resolveRequestUrlString(request.url),
            httpVersion: "HTTP/1.1",
            headers,
            queryString: queryList,
            cookies: [],
            headersSize: -1,
            bodySize: -1,
            ...(body
              ? {
                  postData: {
                    mimeType:
                      contentType ||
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
                              Array.isArray((body as any)[body.mode])
                                ? (body as any)[body.mode]
                                : []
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
