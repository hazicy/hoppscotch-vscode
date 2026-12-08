import type { HoppGQLRequest, HoppRESTRequest } from "@hoppscotch/data";
import { encodeGraphQLBody } from "../graphql/body";
import { sendHttp, type HttpExecutionOptions } from "./transport";
import {
  runPreRequest,
  runPostRequest,
  scriptEnvironments,
  scriptVariables,
  scriptResponse,
  scriptAssertions,
  type ScriptAssertion,
} from "../scripts/execute";

export type HttpRequest = HoppRESTRequest | HoppGQLRequest;

export async function executeHttp(
  request: HttpRequest,
  options: HttpExecutionOptions & { scriptWorker?: URL } = {},
) {
  const deadline = AbortSignal.timeout(options.timeoutMs ?? 30_000);
  const signal = options.signal
    ? AbortSignal.any([deadline, options.signal])
    : deadline;
  const variableValues = options.variables ?? {};
  const rest = "endpoint" in request ? request : undefined;
  const preScript = rest?.preRequestScript?.trim();
  const postScript = rest?.testScript?.trim();
  if (!rest || (!preScript && !postScript)) {
    return {
      ...(await executeRequest(request, { ...options, signal })),
      assertions: [] as ScriptAssertion[],
      variables: variableValues,
    };
  }

  if (!options.scriptWorker) {
    throw new Error("The Hoppscotch script worker is unavailable");
  }

  let envs = scriptEnvironments(variableValues);
  let prepared = rest;
  if (preScript) {
    const result = await runPreRequest(
      options.scriptWorker,
      preScript,
      { request: rest, envs },
      signal,
    );
    prepared = result.updatedRequest ?? rest;
    envs = result.updatedEnvs;
  }

  const response = await executeRequest(prepared, {
    ...options,
    signal,
    variables: scriptVariables(envs),
  });
  if (!postScript) {
    return {
      ...response,
      assertions: [] as ScriptAssertion[],
      variables: scriptVariables(envs),
    };
  }
  const result = await runPostRequest(
    options.scriptWorker,
    postScript,
    {
      request: prepared,
      envs,
      response: scriptResponse(response),
    },
    signal,
  );
  return {
    ...response,
    assertions: scriptAssertions(result.tests),
    variables: scriptVariables(result.envs),
  };
}

async function executeRequest(
  request: HttpRequest,
  options: HttpExecutionOptions = {},
) {
  const variables = options.variables ?? {};
  const resolve = (value: string) =>
    value.replace(/<<([^<>]+)>>/g, (token, key: string) => {
      const name = key.trim();
      return Object.hasOwn(variables, name) ? variables[name] : token;
    });
  const rest = "endpoint" in request ? request : undefined;
  const url = new URL(
    resolve("endpoint" in request ? request.endpoint : request.url).trim(),
  );
  const method = rest?.method.toUpperCase() ?? "POST";
  const headers = request.headers
    .filter(({ active, key }) => active && key)
    .map(({ key, value }) => [resolve(key), resolve(value)]);
  const setHeader = (name: string, value: string) => {
    const index = headers.findIndex(
      ([key]) => key.toLowerCase() === name.toLowerCase(),
    );
    if (index === -1) {
      headers.push([name, value]);
    } else {
      headers[index] = [name, value];
    }
  };

  for (const param of rest?.params ?? []) {
    if (param.active && param.key) {
      url.searchParams.append(resolve(param.key), resolve(param.value));
    }
  }

  const auth = request.auth;
  if (auth?.authActive) {
    switch (auth.authType) {
      case "basic":
        setHeader(
          "Authorization",
          "Basic " +
            Buffer.from(
              `${resolve(auth.username)}:${resolve(auth.password)}`,
            ).toString("base64"),
        );
        break;
      case "bearer":
        if (auth.token) {
          setHeader("Authorization", `Bearer ${resolve(auth.token)}`);
        }
        break;
      case "oauth-2": {
        const oauth = auth as typeof auth & {
          grantTypeInfo?: { token?: string };
          addTo?: "HEADERS" | "QUERY_PARAMS";
        };
        const token = oauth.grantTypeInfo?.token ?? oauth.token;
        if (token && oauth.addTo === "QUERY_PARAMS") {
          url.searchParams.append("access_token", resolve(token));
        } else if (token) {
          setHeader("Authorization", `Bearer ${resolve(token)}`);
        }
        break;
      }
      case "api-key":
        if (
          ["query", "query params", "query_params"].includes(
            auth.addTo.toLowerCase(),
          )
        ) {
          url.searchParams.append(resolve(auth.key), resolve(auth.value));
        } else {
          setHeader(resolve(auth.key), resolve(auth.value));
        }
        break;
    }
  }

  let body: string | FormData | undefined;
  if (!("endpoint" in request)) {
    body = encodeGraphQLBody(request, resolve);
    setHeader("Content-Type", "application/json");
  } else if (method !== "GET" && method !== "HEAD") {
    if (request.body.contentType === "multipart/form-data") {
      const form = new FormData();
      for (const field of request.body.body) {
        if (!field.active || !field.key) {
          continue;
        }
        const key = resolve(field.key);
        if (field.isFile) {
          for (const file of field.value) {
            if (!(file instanceof Blob)) {
              throw new Error(
                `Select a local file for multipart field "${key}"`,
              );
            }
            form.append(key, file);
          }
        } else {
          form.append(key, resolve(field.value));
        }
      }
      body = form;
    } else if (typeof request.body.body === "string") {
      body = resolve(request.body.body);
      if (
        request.body.contentType &&
        !headers.some(([name]) => name.toLowerCase() === "content-type")
      ) {
        setHeader("Content-Type", request.body.contentType);
      }
    }
  }

  return sendHttp(url, method, headers.flat(), body, options);
}
