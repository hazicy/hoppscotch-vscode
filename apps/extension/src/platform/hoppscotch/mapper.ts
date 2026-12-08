import {
  makeGQLRequest,
  makeRESTRequest,
  translateToGQLRequest,
  translateToNewRequest,
  type HoppGQLRequest,
  type HoppRESTRequest,
} from "@hoppscotch/data";
import { editedUrl, requestUrl, type EnvironmentScope } from "@onapi/domain";
import type { EditorRecord } from "@onapi/domain/requests/record";
import type { HoppscotchEnvironment, HoppscotchRequestItem } from "./types";

interface ScriptEventDefinition {
  listen?: string;
  disabled?: boolean;
  script?:
    | string
    | string[]
    | {
        type?: string;
        exec?: string | string[];
      };
}

export function hoppToPostmanVars(value: unknown): string {
  return (typeof value === "string" ? value : "").replace(
    /<<([^<>]+)>>/g,
    "{{$1}}",
  );
}

export function postmanToHoppVars(value: string): string {
  return value.replace(/\{\{([^{}]+)\}\}/g, "<<$1>>");
}

function safeParseJson<T>(raw: string | undefined | null): T | undefined {
  if (!raw) {
    return undefined;
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    return undefined;
  }
}

function buildPostmanUrl(
  rawEndpoint: string,
  extraQuery?: Array<{
    key: string;
    value: string;
    disabled: boolean;
    description: string;
  }>,
) {
  const endpoint = hoppToPostmanVars(rawEndpoint.trim());
  if (!endpoint) {
    return {
      raw: "",
      query: extraQuery || [],
    };
  }
  const parsedUrl = editedUrl(endpoint);
  const existingQuery = Array.isArray(parsedUrl.query) ? parsedUrl.query : [];
  const mergedQuery =
    extraQuery && extraQuery.length > 0 ? extraQuery : existingQuery;
  return {
    ...parsedUrl,
    raw: endpoint,
    query: mergedQuery,
  };
}

function editorAuth(
  auth: HoppRESTRequest["auth"] | null | undefined,
): import("@onapi/domain").HttpRequest["auth"] {
  if (!auth?.authActive) {
    return { type: "noauth" };
  }
  const field = (key: string, value: unknown) => ({
    key,
    value: hoppToPostmanVars(value),
  });
  switch (auth.authType) {
    case "basic":
      return {
        type: "basic",
        basic: [
          field("username", auth.username),
          field("password", auth.password),
        ],
      };
    case "bearer":
      return { type: "bearer", bearer: [field("token", auth.token)] };
    case "api-key":
      return {
        type: "apikey",
        apikey: [
          field("key", auth.key),
          field("value", auth.value),
          field("in", auth.addTo),
        ],
      };
    case "oauth-2": {
      const oauth = auth as typeof auth & {
        grantTypeInfo?: { token?: string };
        addTo?: "HEADERS" | "QUERY_PARAMS";
      };
      const token = oauth.grantTypeInfo?.token ?? oauth.token;
      if (oauth.addTo === "QUERY_PARAMS") {
        return {
          type: "apikey",
          apikey: [
            field("key", "access_token"),
            field("value", token),
            field("in", "query"),
          ],
        };
      }
      return { type: "bearer", bearer: [field("token", token)] };
    }
    default:
      return { type: "noauth" };
  }
}

function toOnapiRequest(
  item: HoppscotchRequestItem,
  parentId: string,
  protocol: "rest" | "gql",
  sort: number,
): EditorRecord {
  const rawObj = safeParseJson<Record<string, unknown>>(item.request) || {};

  if (protocol === "gql" || item.type === "GQL") {
    const gqlReq: HoppGQLRequest = {
      ...rawObj,
      ...translateToGQLRequest(rawObj),
      v: typeof rawObj.v === "number" ? rawObj.v : 2,
    };
    const headers = (gqlReq.headers || []).map((h) => ({
      key: hoppToPostmanVars(h.key || ""),
      value: hoppToPostmanVars(h.value || ""),
      disabled: h.active === false,
      description: "",
    }));
    const gqlUrl = buildPostmanUrl(gqlReq.url || "");
    return {
      id: item.id,
      parentId,
      name: item.title || gqlReq.name || "Untitled GraphQL",
      kind: "graphql",
      method: "POST",
      url: gqlUrl.raw,
      sort,
      request: {
        method: "POST",
        url: gqlUrl,
        header: headers,
        auth: editorAuth(gqlReq.auth),
        body: {
          mode: "graphql",
          graphql: {
            query: gqlReq.query || "",
            variables: gqlReq.variables || "",
          },
        },
      },
      hoppscotch: {
        id: item.id,
        collectionId: parentId,
        type: "GQL",
        native: gqlReq,
      },
    } as EditorRecord;
  }

  const restReq: HoppRESTRequest = translateToNewRequest(rawObj);
  const headers = (restReq.headers || []).map((h) => ({
    key: hoppToPostmanVars(h.key || ""),
    value: hoppToPostmanVars(h.value || ""),
    disabled: h.active === false,
    description: "",
  }));
  const query = (restReq.params || []).map((p) => ({
    key: hoppToPostmanVars(p.key || ""),
    value: hoppToPostmanVars(p.value || ""),
    disabled: p.active === false,
    description: "",
  }));
  const rawBody =
    typeof restReq.body?.body === "string"
      ? hoppToPostmanVars(restReq.body.body)
      : "";
  const restUrl = buildPostmanUrl(restReq.endpoint || "", query);

  return {
    id: item.id,
    parentId,
    name: item.title || restReq.name || "Untitled Request",
    kind: "api",
    method: (restReq.method || "GET").toUpperCase(),
    url: restUrl.raw,
    sort,
    event: (
      [
        ["prerequest", restReq.preRequestScript],
        ["test", restReq.testScript],
      ] as const
    ).flatMap(([listen, script]): ScriptEventDefinition[] =>
      script ? [{ listen, script: { exec: script.split("\n") } }] : [],
    ),
    request: {
      method: (restReq.method || "GET").toUpperCase(),
      url: restUrl,
      header: headers,
      auth: editorAuth(restReq.auth),
      body:
        typeof restReq.body?.body === "string"
          ? {
              mode: "raw",
              raw: rawBody,
            }
          : undefined,
    },
    hoppscotch: {
      id: item.id,
      collectionId: parentId,
      type: "REST",
      native: restReq,
    },
  } as EditorRecord;
}

interface HoppExportedCollection {
  id?: string;
  _ref_id?: string;
  name?: string;
  folders?: HoppExportedCollection[];
  requests?: Array<
    Record<string, unknown> & { id?: string; _ref_id?: string; name?: string }
  >;
}

export function mapHoppscotchExportedJsonToEditorRecords(
  exportedJson: string,
  protocol: "rest" | "gql",
): EditorRecord[] {
  const parsed = safeParseJson<
    HoppExportedCollection | HoppExportedCollection[]
  >(exportedJson);
  const roots = Array.isArray(parsed) ? parsed : parsed ? [parsed] : [];
  const records: EditorRecord[] = [];
  let sortCounter = 1;

  const visit = (
    nodes: HoppExportedCollection[],
    parentId: string,
    pathPrefix: string,
  ) => {
    nodes.forEach((node, idx) => {
      const folderId = node.id || node._ref_id || `${pathPrefix}-f-${idx}`;
      records.push({
        id: folderId,
        parentId,
        name: node.name || "Untitled Collection",
        kind: "folder",
        sort: sortCounter++,
        hoppscotch: {
          id: folderId,
          type: protocol === "gql" ? "GQL" : "REST",
        },
      } as EditorRecord);

      if (Array.isArray(node.requests)) {
        node.requests.forEach((req, rIdx) => {
          const reqId = req.id || req._ref_id || `${folderId}-r-${rIdx}`;
          const isGql =
            protocol === "gql" ||
            (typeof req.query === "string" && !req.method);
          records.push(
            toOnapiRequest(
              {
                id: reqId,
                title: req.name || "Untitled Request",
                type: isGql ? "GQL" : "REST",
                request: JSON.stringify(req),
              },
              folderId,
              isGql ? "gql" : "rest",
              sortCounter++,
            ),
          );
        });
      }

      if (Array.isArray(node.folders) && node.folders.length > 0) {
        visit(node.folders, folderId, folderId);
      }
    });
  };

  visit(roots, "0", protocol);
  return records;
}

interface HoppEnvVariable {
  key?: string;
  initialValue?: string;
  currentValue?: string;
  value?: string;
  secret?: boolean;
}

export function mapHoppscotchEnvironmentsToScopes(
  environments: HoppscotchEnvironment[],
): EnvironmentScope[] {
  const seenIds = new Set<string>();
  const result: EnvironmentScope[] = [];

  environments.forEach((env, index) => {
    if (env.isGlobal) {
      return;
    }
    const rawId = typeof env.id === "string" ? env.id.trim() : "";
    let id = rawId || `hopp-env-${index}`;
    while (seenIds.has(id)) {
      id = `${id}-${index}`;
    }
    seenIds.add(id);

    const rawVars = safeParseJson<HoppEnvVariable[]>(env.variables) || [];
    result.push({
      id,
      name: env.name || "Unnamed Environment",
      values: rawVars
        .filter((v) => typeof v?.key === "string" && v.key.trim().length > 0)
        .map((v) => ({
          key: v.key || "",
          value: v.currentValue ?? v.initialValue ?? v.value ?? "",
          initialValue: v.initialValue ?? v.value ?? "",
          enabled: true,
          type: v.secret ? "secret" : "default",
        })),
    } as EnvironmentScope);
  });

  return result;
}

export function mapEditorRequest(
  record: Pick<EditorRecord, "id" | "name" | "kind"> & {
    request?: import("@onapi/domain").HttpRequest;
    event?: ScriptEventDefinition[];
  },
): HoppRESTRequest | HoppGQLRequest {
  const request = record.request;
  const headers = (request?.header ?? []).map((header) => ({
    key: postmanToHoppVars(header.key ?? ""),
    value: postmanToHoppVars(header.value ?? ""),
    active: !header.disabled,
  }));
  const url = postmanToHoppVars(requestUrl(record));
  const auth = request?.auth;
  const fields =
    auth?.type && auth.type !== "noauth" ? auth[auth.type] : undefined;
  const value = (key: string) =>
    postmanToHoppVars(
      String(fields?.find((field) => field.key === key)?.value ?? ""),
    );
  const nativeAuth: HoppRESTRequest["auth"] =
    auth?.type === "basic"
      ? {
          authType: "basic",
          authActive: true,
          username: value("username"),
          password: value("password"),
        }
      : auth?.type === "bearer"
        ? { authType: "bearer", authActive: true, token: value("token") }
        : auth?.type === "apikey"
          ? {
              authType: "api-key",
              authActive: true,
              key: value("key"),
              value: value("value"),
              addTo: value("in"),
            }
          : { authType: "none", authActive: true };

  if (record.kind === "graphql") {
    const graphql = request?.body?.graphql;
    return makeGQLRequest({
      name: record.name,
      url,
      headers,
      query: postmanToHoppVars(graphql?.query ?? ""),
      variables: postmanToHoppVars(
        typeof graphql?.variables === "string"
          ? graphql.variables
          : JSON.stringify(graphql?.variables ?? {}),
      ),
      auth: nativeAuth,
    });
  }

  const urlParams =
    typeof request?.url === "object" ? request.url.query : undefined;
  const params = Array.isArray(urlParams) ? urlParams : [];
  const hasParams = params.length > 0;
  const fragment = url.indexOf("#");
  const query = url.indexOf("?");
  const endpoint =
    hasParams && query !== -1 && (fragment === -1 || query < fragment)
      ? url.slice(0, query) + (fragment === -1 ? "" : url.slice(fragment))
      : url;
  const script = (name: string) =>
    (record.event ?? [])
      .filter((event) => event.listen === name && !event.disabled)
      .map((event) => {
        const exec =
          event.script &&
          typeof event.script === "object" &&
          "exec" in event.script
            ? event.script.exec
            : event.script;
        return Array.isArray(exec) ? exec.join("\n") : (exec ?? "");
      })
      .join("\n");
  const body = request?.body;
  const contentType =
    headers.find(
      (header) => header.active && header.key.toLowerCase() === "content-type",
    )?.value ?? "text/plain";

  return makeRESTRequest({
    id: record.id,
    name: record.name,
    endpoint,
    method: request?.method || "GET",
    params: params.map((param) => ({
      key: postmanToHoppVars(param.key ?? ""),
      value: postmanToHoppVars(param.value ?? ""),
      active: !param.disabled,
    })),
    headers,
    preRequestScript: script("prerequest"),
    testScript: script("test"),
    auth: nativeAuth,
    body:
      body?.mode === "raw" && typeof body.raw === "string"
        ? {
            contentType: contentType as "text/plain",
            body: postmanToHoppVars(body.raw),
          }
        : { contentType: null, body: null },
  });
}

export function mapEnvironmentScopeToHoppscotchVariablesJson(
  scope: EnvironmentScope,
): string {
  const vars = Array.isArray((scope as any).values)
    ? (scope as any).values
    : Array.isArray((scope as any).variables)
      ? (scope as any).variables
      : [];
  return JSON.stringify(
    vars.map((v: any) => ({
      key: String(v?.key ?? ""),
      initialValue: String(v?.initialValue ?? v?.value ?? ""),
      currentValue: String(v?.value ?? v?.initialValue ?? ""),
      secret: v?.type === "secret" || Boolean(v?.secret),
    })),
  );
}
