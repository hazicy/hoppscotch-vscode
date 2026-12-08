import { STATUS_CODES } from "node:http";
import { setTimeout as delay } from "node:timers/promises";
import type { ExecutionContext, ProtocolAdapter } from "../execution";
import type { ExecutionEvent, ProtocolEventType } from "@onapi/shared/contracts";
import { executeHttp, type HttpRequest } from "./execute";
import type { HttpExecutionOptions, HttpResponse } from "./transport";

export interface HttpRunPlan {
  requests: Array<{ id: string; request: HttpRequest }>;
  variables?: Record<string, string>;
  iterations?: number;
  iterationVariables?: Array<Record<string, string>>;
  delayMs?: number;
  timeoutMs?: number;
  rejectUnauthorized?: boolean;
  network?: HttpExecutionOptions["network"];
}

function responseMetadata(response: Omit<HttpResponse, "body">) {
  return {
    code: response.status,
    status: STATUS_CODES[response.status],
    header: Object.entries(response.headers).flatMap(([key, values]) =>
      [values].flat().map((value) => ({ key, value })),
    ),
    responseTime: response.durationMs,
  };
}

const eventTypes: Partial<Record<ExecutionEvent["type"], ProtocolEventType>> = {
  request: "response.received",
  responseData: "response.chunk",
  assertion: "assertion.completed",
  exception: "execution.error",
};

export class HttpAdapter implements ProtocolAdapter<
  HttpRunPlan,
  ExecutionEvent
> {
  readonly protocol = "http" as const;
  private readonly controller = new AbortController();

  constructor(private readonly scriptWorker: URL) {}

  cancel() {
    this.controller.abort(new Error("Run cancelled"));
  }

  async execute(
    plan: HttpRunPlan,
    context: ExecutionContext,
  ): Promise<ExecutionEvent> {
    const signal = this.controller.signal;
    const publish = (event: ExecutionEvent) => {
      context.publish({
        protocol: this.protocol,
        type: event.error
          ? "execution.error"
          : (eventTypes[event.type] ?? "runtime.event"),
        native: event,
      });
      return event;
    };

    publish({ type: "start" });
    let variables = plan.variables ?? {};
    let index = 0;
    let lastError: ExecutionEvent["error"] = null;
    try {
      signal.throwIfAborted();
      for (let iteration = 0; iteration < (plan.iterations ?? 1); iteration++) {
        const iterationVariables = plan.iterationVariables?.[iteration];
        for (const { id, request } of plan.requests) {
          signal.throwIfAborted();
          if (index && plan.delayMs) {
            await delay(plan.delayMs, undefined, { signal });
          }
          const item = { id, name: request.name };
          const cursor = { iteration, position: index++ };
          publish({ type: "beforeItem", item, cursor });
          try {
            const result = await executeHttp(request, {
              signal,
              scriptWorker: this.scriptWorker,
              variables: { ...variables, ...iterationVariables },
              timeoutMs: plan.timeoutMs,
              rejectUnauthorized: plan.rejectUnauthorized,
              network: plan.network,
              onEventStream: (response) =>
                publish({
                  type: "responseStart",
                  item,
                  cursor,
                  response: responseMetadata(response),
                }),
              onEventData: (data) =>
                publish({ type: "responseData", item, cursor, data }),
            });
            variables = { ...result.variables };
            publish({
              type: "request",
              item,
              cursor,
              response: {
                ...responseMetadata(result),
                stream: result.body.toJSON(),
                responseSize: result.body.byteLength,
              },
            });
            if (result.assertions.length) {
              publish({
                type: "assertion",
                item,
                cursor,
                assertions: result.assertions.map(({ name, error }) => ({
                  assertion: name,
                  error: error ? { message: error } : null,
                })),
              });
            }
          } catch (error) {
            signal.throwIfAborted();
            lastError = {
              message: error instanceof Error ? error.message : String(error),
            };
            publish({ type: "request", item, cursor, error: lastError });
          }
          publish({ type: "item", item, cursor });
        }
      }
    } catch (error) {
      lastError = {
        message: error instanceof Error ? error.message : String(error),
      };
    }
    return publish({ type: "done", error: lastError });
  }
}
