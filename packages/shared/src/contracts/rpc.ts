import type { HoppscotchSyncStatus } from "../hoppscotch/workspace";
import type { VariableInspectionResult } from "../variables/inspect";

export interface RpcMethodDef<Params = unknown, Result = unknown> {
  params: Params;
  result: Result;
}

export interface RequestPanelRpcSchema extends RpcSchema {
  generateCode: RpcMethodDef<
    { apiData: any; language?: string; variant?: string },
    {
      code: string;
      language: string;
      variant: string;
      syntax: string;
      languages: Array<{
        key: string;
        label: string;
        syntax_mode: string;
        variants: Array<{ key: string }>;
      }>;
    }
  >;
  getCodeHar: RpcMethodDef<{ apiData: any }, Record<string, unknown>>;
  copyAsCurl: RpcMethodDef<{ apiData: any }, { copied: true }>;
  getSyncStatus: RpcMethodDef<Record<string, never>, HoppscotchSyncStatus>;
  inspectVariable: RpcMethodDef<{ name: string }, VariableInspectionResult>;
}

export type RpcSchema = Record<string, RpcMethodDef<any, any>>;

export interface RpcRequestEnvelope<
  Method extends string = string,
  Params = unknown,
> {
  kind: "onapi:rpc:request";
  id: string;
  method: Method;
  params: Params;
}

export interface RpcSuccessEnvelope<Result = unknown> {
  kind: "onapi:rpc:response";
  id: string;
  ok: true;
  result: Result;
}

export interface RpcErrorEnvelope {
  kind: "onapi:rpc:response";
  id: string;
  ok: false;
  error: {
    message: string;
    code?: string;
  };
}

export type RpcResponseEnvelope<Result = unknown> =
  | RpcSuccessEnvelope<Result>
  | RpcErrorEnvelope;

export function isRpcRequest(value: unknown): value is RpcRequestEnvelope {
  return (
    Boolean(value) &&
    typeof value === "object" &&
    (value as RpcRequestEnvelope).kind === "onapi:rpc:request" &&
    typeof (value as RpcRequestEnvelope).id === "string" &&
    typeof (value as RpcRequestEnvelope).method === "string"
  );
}

export function isRpcResponse(value: unknown): value is RpcResponseEnvelope {
  return (
    Boolean(value) &&
    typeof value === "object" &&
    (value as RpcResponseEnvelope).kind === "onapi:rpc:response" &&
    typeof (value as RpcResponseEnvelope).id === "string" &&
    typeof (value as RpcResponseEnvelope).ok === "boolean"
  );
}

export type RpcHandlers<Schema extends RpcSchema> = {
  [K in keyof Schema]: (
    params: Schema[K]["params"],
  ) => Promise<Schema[K]["result"]> | Schema[K]["result"];
};

export function createRpcServer<Schema extends RpcSchema>(
  handlers: RpcHandlers<Schema>,
  postResponse: (envelope: RpcResponseEnvelope) => void | Promise<void>,
) {
  return async function handleMessage(message: unknown): Promise<boolean> {
    if (!isRpcRequest(message)) {
      return false;
    }
    const handler = handlers[message.method as keyof Schema];
    if (!handler) {
      await postResponse({
        kind: "onapi:rpc:response",
        id: message.id,
        ok: false,
        error: {
          code: "METHOD_NOT_FOUND",
          message: `Unknown RPC method: ${message.method}`,
        },
      });
      return true;
    }
    try {
      const result = await handler(message.params);
      await postResponse({
        kind: "onapi:rpc:response",
        id: message.id,
        ok: true,
        result,
      });
    } catch (error) {
      await postResponse({
        kind: "onapi:rpc:response",
        id: message.id,
        ok: false,
        error: {
          message: error instanceof Error ? error.message : String(error),
        },
      });
    }
    return true;
  };
}

export function createRpcClient<Schema extends RpcSchema>(
  postRequest: (envelope: RpcRequestEnvelope) => void | Promise<void>,
  options: { timeoutMs?: number } = {},
) {
  let seq = 0;
  const pending = new Map<
    string,
    {
      resolve: (value: unknown) => void;
      reject: (reason: Error) => void;
      timer?: ReturnType<typeof setTimeout>;
    }
  >();

  function receive(message: unknown): boolean {
    if (!isRpcResponse(message)) {
      return false;
    }
    const entry = pending.get(message.id);
    if (!entry) {
      return false;
    }
    pending.delete(message.id);
    if (entry.timer) {
      clearTimeout(entry.timer);
    }
    if (message.ok) {
      entry.resolve(message.result);
    } else {
      entry.reject(new Error(message.error.message));
    }
    return true;
  }

  async function call<K extends keyof Schema & string>(
    method: K,
    params: Schema[K]["params"],
  ): Promise<Schema[K]["result"]> {
    const id = `rpc_${++seq}`;
    return new Promise<Schema[K]["result"]>((resolve, reject) => {
      const timer =
        options.timeoutMs && options.timeoutMs > 0
          ? setTimeout(() => {
              pending.delete(id);
              reject(new Error(`RPC timeout for method: ${method}`));
            }, options.timeoutMs)
          : undefined;
      pending.set(id, {
        resolve: resolve as (value: unknown) => void,
        reject,
        timer,
      });
      Promise.resolve(
        postRequest({
          kind: "onapi:rpc:request",
          id,
          method,
          params,
        }),
      ).catch((error) => {
        pending.delete(id);
        if (timer) {
          clearTimeout(timer);
        }
        reject(error instanceof Error ? error : new Error(String(error)));
      });
    });
  }

  function dispose() {
    for (const [id, entry] of pending.entries()) {
      if (entry.timer) {
        clearTimeout(entry.timer);
      }
      entry.reject(new Error("RPC client disposed"));
      pending.delete(id);
    }
  }

  return { call, receive, dispose };
}
