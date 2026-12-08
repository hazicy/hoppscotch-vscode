import { Worker } from "node:worker_threads";
import { STATUS_CODES } from "node:http";
import type { HoppRESTRequest } from "@hoppscotch/data";
import type { HttpResponse } from "../http/transport";

export interface ScriptAssertion {
  name: string;
  error?: string;
}

interface TestDescriptor {
  descriptor: string;
  expectResults: Array<{ status: "pass" | "fail" | "error"; message: string }>;
  children: TestDescriptor[];
}

interface ScriptEnvironments {
  global: [];
  selected: Array<{
    key: string;
    currentValue: string;
    initialValue: string;
    secret: boolean;
  }>;
}

type ScriptResult<T> =
  | { _tag: "Right"; right: T }
  | { _tag: "Left"; left: string };

export function scriptEnvironments(
  variables: Readonly<Record<string, string>>,
): ScriptEnvironments {
  return {
    global: [],
    selected: Object.entries(variables).map(([key, value]) => ({
      key,
      currentValue: value,
      initialValue: value,
      secret: false,
    })),
  };
}

export function scriptVariables(
  envs: ScriptEnvironments,
): Record<string, string> {
  return Object.fromEntries(
    envs.selected.map(({ key, currentValue }) => [key, currentValue]),
  );
}

export function scriptResponse(response: HttpResponse) {
  const text = response.body.toString("utf8");
  let body: unknown = text;
  if (String(response.headers["content-type"]).includes("json")) {
    try {
      body = JSON.parse(text);
    } catch {
      // Invalid JSON remains available as response text.
    }
  }
  return {
    status: response.status,
    statusText: STATUS_CODES[response.status] ?? "",
    responseTime: response.durationMs,
    headers: Object.entries(response.headers).flatMap(([key, values]) =>
      [values].flat().map((value) => ({ key, value })),
    ),
    body,
  };
}

export function scriptAssertions(tests: TestDescriptor[]): ScriptAssertion[] {
  return tests.flatMap((test) => {
    const errors = test.expectResults
      .filter((result) => result.status !== "pass")
      .map((result) => result.message);
    const own = test.expectResults.length
      ? [{ name: test.descriptor, error: errors.join("\n") || undefined }]
      : [];
    return [...own, ...scriptAssertions(test.children)];
  });
}

interface ScriptOptions {
  request: HoppRESTRequest;
  envs: ScriptEnvironments;
}

export function runPreRequest(
  worker: URL,
  script: string,
  options: ScriptOptions,
  signal: AbortSignal,
) {
  return runScript<{
    updatedEnvs: ScriptEnvironments;
    updatedRequest?: HoppRESTRequest;
  }>(worker, { phase: "pre", script, options }, signal);
}

export function runPostRequest(
  worker: URL,
  script: string,
  options: ScriptOptions & { response: ReturnType<typeof scriptResponse> },
  signal: AbortSignal,
) {
  return runScript<{ envs: ScriptEnvironments; tests: TestDescriptor[] }>(
    worker,
    { phase: "post", script, options },
    signal,
  );
}

async function runScript<T>(
  url: URL,
  workerData: object,
  signal: AbortSignal,
): Promise<T> {
  signal.throwIfAborted();
  const worker = new Worker(url, { workerData, execArgv: [] });
  const stop = () => void worker.terminate();
  signal.addEventListener("abort", stop, { once: true });
  try {
    const result = await new Promise<ScriptResult<T>>((resolve, reject) => {
      worker.once("message", resolve);
      worker.once("error", reject);
      worker.once("exit", (code) =>
        reject(
          signal.reason ?? new Error(`Script worker exited with code ${code}`),
        ),
      );
    });
    signal.throwIfAborted();
    if (result._tag === "Left") {
      throw new Error(result.left);
    }
    return result.right;
  } finally {
    signal.removeEventListener("abort", stop);
    await worker.terminate();
  }
}
