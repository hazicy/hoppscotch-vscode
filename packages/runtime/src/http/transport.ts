import { Agent, ProxyAgent, request } from "undici";
import { proxyUrl, type NetworkOptions } from "../network/proxy";

export interface HttpExecutionOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  network?: NetworkOptions;
  rejectUnauthorized?: boolean;
  variables?: Readonly<Record<string, string>>;
  onEventStream?: (response: Omit<HttpResponse, "body">) => void;
  onEventData?: (text: string) => void;
}

export interface HttpResponse {
  status: number;
  headers: Record<string, string | string[]>;
  body: Buffer;
  durationMs: number;
}

export async function sendHttp(
  url: URL,
  method: string,
  headers: string[],
  body: string | FormData | undefined,
  options: HttpExecutionOptions,
): Promise<HttpResponse> {
  const tls = { rejectUnauthorized: options.rejectUnauthorized ?? true };
  const proxy = options.network && proxyUrl(url, options.network);
  const dispatcher = proxy
    ? new ProxyAgent({ uri: proxy.href, requestTls: tls })
    : new Agent({ connect: tls });

  const started = performance.now();

  try {
    const response = await request(url, {
      method,
      headers,
      body,
      signal: options.signal,
      dispatcher,
    });
    const responseHeaders = Object.fromEntries(
      Object.entries(response.headers).filter(
        (entry): entry is [string, string | string[]] => entry[1] !== undefined,
      ),
    );
    const result = {
      status: response.statusCode,
      headers: responseHeaders,
      durationMs: performance.now() - started,
    };
    if (
      options.onEventData &&
      String(responseHeaders["content-type"])
        .split(";")[0]
        .trim()
        .toLowerCase() === "text/event-stream"
    ) {
      options.onEventStream?.(result);
      const decoder = new TextDecoder();
      const chunks: Buffer[] = [];
      for await (const chunk of response.body) {
        const bytes = Buffer.from(chunk);
        chunks.push(bytes);
        options.onEventData(decoder.decode(bytes, { stream: true }));
      }
      const remainder = decoder.decode();
      if (remainder) {
        options.onEventData(remainder);
      }
      return {
        ...result,
        body: Buffer.concat(chunks),
        durationMs: performance.now() - started,
      };
    }
    const responseBody = Buffer.from(await response.body.arrayBuffer());
    return {
      ...result,
      body: responseBody,
      durationMs: performance.now() - started,
    };
  } finally {
    await dispatcher.destroy();
  }
}
