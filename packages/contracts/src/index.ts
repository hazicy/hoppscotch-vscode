import type {
  HttpProjectConfig,
  EnvironmentScope,
  SerializedCookieJar,
} from "@onapi/domain";
import type { RequestDefinition, ResponseDefinition } from "postman-collection";

export type ExecutionError = {
  name?: string;
  message: string;
  code?: string;
  stack?: string;
};
export type SerializedResponse = Omit<ResponseDefinition, "stream"> & {
  stream?: { type: "Buffer"; data: number[] };
  status?: string;
  responseTime?: number;
  responseSize?: number;
};
export interface ExecutionAssertion {
  assertion?: string;
  name?: string;
  error?: ExecutionError | null;
  skipped?: boolean;
}
export type ExecutionEvent = {
  type:
    | "start"
    | "beforeItem"
    | "request"
    | "responseStart"
    | "responseData"
    | "console"
    | "assertion"
    | "exception"
    | "prerequest"
    | "test"
    | "item"
    | "done";
  error?: ExecutionError | null;
  cursor?: unknown;
  environment?: EnvironmentScope;
  globals?: HttpProjectConfig["options"]["globals"];
  cookieJar?: SerializedCookieJar;
  cookies?: unknown;
  assertions?: ExecutionAssertion[];
  messages?: unknown[];
  level?: keyof typeof console;
  timestamp?: number;
  request?: RequestDefinition;
  response?: SerializedResponse;
  [key: string]: unknown;
};
export * from "./execution";

export * from "./testing";
