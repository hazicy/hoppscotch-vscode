import { randomBytes, timingSafeEqual } from "node:crypto";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import * as vscode from "vscode";
import {
  DEFAULT_HOPPSCOTCH_BACKEND_URL,
  DEFAULT_HOPPSCOTCH_SERVER_URL,
  type HoppscotchApiType,
  type HoppscotchConfig,
  type HoppscotchSession,
} from "./types";

const SESSION_SECRET_KEY = "onapi.hoppscotch.session";
const LOGIN_TIMEOUT_MS = 5 * 60 * 1000;
const EXPIRY_BUFFER_MS = 60_000;
const FALLBACK_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

export const hoppscotchSessionChanged = new vscode.EventEmitter<
  HoppscotchSession | undefined
>();

function trimTrailingSlash(url: string): string {
  return url.replace(/\/+$/, "");
}

function detectApiType(
  serverUrl: string,
  backendUrl: string,
): HoppscotchApiType {
  try {
    const serverHost = new URL(serverUrl).hostname;
    const backendHost = new URL(backendUrl).hostname;
    if (
      serverHost === "hoppscotch.io" ||
      serverHost.endsWith(".hoppscotch.io") ||
      backendHost === "api.hoppscotch.io"
    ) {
      return "cloud";
    }
  } catch {
    // ignore invalid URL
  }
  return "self-hosted";
}

function jwtExpiresAt(token: string): number {
  try {
    const payload = token.split(".")[1];
    if (!payload) {
      return Date.now() + FALLBACK_TOKEN_TTL_MS;
    }
    const decoded = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8"),
    ) as { exp?: number };
    if (decoded.exp) {
      return decoded.exp * 1000;
    }
  } catch {
    // ignore non-JWT
  }
  return Date.now() + FALLBACK_TOKEN_TTL_MS;
}

export function getHoppscotchConfig(): HoppscotchConfig {
  const config = vscode.workspace.getConfiguration("onapi");
  const serverUrl = trimTrailingSlash(
    config.get<string>("hoppscotch.serverUrl", DEFAULT_HOPPSCOTCH_SERVER_URL) ||
      DEFAULT_HOPPSCOTCH_SERVER_URL,
  );
  const backendUrl = trimTrailingSlash(
    config.get<string>(
      "hoppscotch.backendUrl",
      DEFAULT_HOPPSCOTCH_BACKEND_URL,
    ) || DEFAULT_HOPPSCOTCH_BACKEND_URL,
  );
  const firebaseApiKey = (
    config.get<string>("hoppscotch.firebaseApiKey", "") ||
    process.env.HOPPSCOTCH_FIREBASE_API_KEY ||
    ""
  ).trim();
  return {
    serverUrl,
    backendUrl,
    graphqlUrl: `${backendUrl}/graphql`,
    apiType: detectApiType(serverUrl, backendUrl),
    firebaseApiKey: firebaseApiKey || undefined,
  };
}

let cachedDiscoveredFirebaseKey: string | undefined;

async function resolveFirebaseWebApiKey(
  serverUrl: string,
  configuredKey?: string,
): Promise<string> {
  if (configuredKey) {
    return configuredKey;
  }
  if (cachedDiscoveredFirebaseKey) {
    return cachedDiscoveredFirebaseKey;
  }

  try {
    const htmlRes = await fetch(serverUrl, {
      signal: AbortSignal.timeout(8_000),
    });
    if (htmlRes.ok) {
      const html = await htmlRes.text();
      const inlineMatch = html.match(/AIza[0-9A-Za-z_-]{35}/);
      if (inlineMatch) {
        cachedDiscoveredFirebaseKey = inlineMatch[0];
        return cachedDiscoveredFirebaseKey;
      }
      const scriptMatches = Array.from(
        html.matchAll(/<script[^>]+src="([^"]+\.js)"/g),
      ).map((m) => m[1]);
      for (const src of scriptMatches.slice(0, 6)) {
        const scriptUrl = new URL(src, serverUrl).toString();
        const jsRes = await fetch(scriptUrl, {
          signal: AbortSignal.timeout(8_000),
        });
        if (!jsRes.ok) {
          continue;
        }
        const js = await jsRes.text();
        const keyMatch = js.match(/AIza[0-9A-Za-z_-]{35}/);
        if (keyMatch) {
          cachedDiscoveredFirebaseKey = keyMatch[0];
          return cachedDiscoveredFirebaseKey;
        }
      }
    }
  } catch {
    // fall through to actionable error
  }

  throw new Error(
    "Hoppscotch Cloud requires a Firebase Web API key to exchange the login token. Set 'onapi.hoppscotch.firebaseApiKey' in VS Code settings.",
  );
}

async function exchangeFirebaseCustomToken(
  customToken: string,
  serverUrl: string,
  configuredKey?: string,
): Promise<{ idToken: string; refreshToken?: string }> {
  const apiKey = await resolveFirebaseWebApiKey(serverUrl, configuredKey);
  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${apiKey}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Referer: serverUrl,
      },
      body: JSON.stringify({ token: customToken, returnSecureToken: true }),
      signal: AbortSignal.timeout(10_000),
    },
  );

  const data = (await res.json()) as {
    idToken?: string;
    refreshToken?: string;
    error?: { message?: string };
  };

  if (!res.ok || !data.idToken) {
    throw new Error(
      data.error?.message || `Firebase token exchange failed (${res.status})`,
    );
  }

  return {
    idToken: data.idToken,
    refreshToken: data.refreshToken,
  };
}

async function refreshFirebaseToken(
  firebaseRefreshToken: string,
  serverUrl: string,
  configuredKey?: string,
): Promise<{ idToken: string; refreshToken?: string }> {
  const apiKey = await resolveFirebaseWebApiKey(serverUrl, configuredKey);
  const res = await fetch(
    `https://securetoken.googleapis.com/v1/token?key=${apiKey}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Referer: serverUrl,
      },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: firebaseRefreshToken,
      }).toString(),
      signal: AbortSignal.timeout(10_000),
    },
  );

  const data = (await res.json()) as {
    id_token?: string;
    refresh_token?: string;
    error?: { message?: string };
  };

  if (!res.ok || !data.id_token) {
    throw new Error(
      data.error?.message || `Firebase token refresh failed (${res.status})`,
    );
  }

  return {
    idToken: data.id_token,
    refreshToken: data.refresh_token,
  };
}

export async function getHoppscotchSession(
  context: vscode.ExtensionContext,
): Promise<HoppscotchSession | undefined> {
  const raw = await context.secrets.get(SESSION_SECRET_KEY);
  if (!raw) {
    return undefined;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<HoppscotchSession>;
    if (!parsed.accessToken) {
      return undefined;
    }
    const defaults = getHoppscotchConfig();
    const serverUrl = parsed.serverUrl || defaults.serverUrl;
    const backendUrl = parsed.backendUrl || defaults.backendUrl;
    return {
      accessToken: parsed.accessToken,
      refreshToken: parsed.refreshToken,
      firebaseRefreshToken: parsed.firebaseRefreshToken,
      expiresAt: parsed.expiresAt,
      serverUrl,
      backendUrl,
      apiType: parsed.apiType || detectApiType(serverUrl, backendUrl),
    };
  } catch {
    return undefined;
  }
}

export async function getValidHoppscotchAccessToken(
  context: vscode.ExtensionContext,
): Promise<{ accessToken: string; session: HoppscotchSession }> {
  const session = await getHoppscotchSession(context);
  if (!session?.accessToken) {
    throw new Error(
      "Not signed in to Hoppscotch. Run 'OnAPI: Sign in to Hoppscotch' first.",
    );
  }

  const isExpiring =
    typeof session.expiresAt === "number" &&
    Date.now() >= session.expiresAt - EXPIRY_BUFFER_MS;

  if (
    isExpiring &&
    session.apiType === "cloud" &&
    session.firebaseRefreshToken
  ) {
    const config = getHoppscotchConfig();
    const refreshed = await refreshFirebaseToken(
      session.firebaseRefreshToken,
      session.serverUrl,
      config.firebaseApiKey,
    );
    const updatedSession: HoppscotchSession = {
      ...session,
      accessToken: refreshed.idToken,
      firebaseRefreshToken:
        refreshed.refreshToken || session.firebaseRefreshToken,
      expiresAt: jwtExpiresAt(refreshed.idToken),
    };
    await saveHoppscotchSession(context, updatedSession);
    return { accessToken: updatedSession.accessToken, session: updatedSession };
  }

  return { accessToken: session.accessToken, session };
}

export async function saveHoppscotchSession(
  context: vscode.ExtensionContext,
  session: HoppscotchSession,
): Promise<void> {
  await context.secrets.store(SESSION_SECRET_KEY, JSON.stringify(session));
  hoppscotchSessionChanged.fire(session);
}

export async function clearHoppscotchSession(
  context: vscode.ExtensionContext,
): Promise<void> {
  await context.secrets.delete(SESSION_SECRET_KEY);
  hoppscotchSessionChanged.fire(undefined);
}

function safeNonceEquals(expected: string, actual: string): boolean {
  const expectedBuf = Buffer.from(expected, "utf8");
  const actualBuf = Buffer.from(actual, "utf8");
  if (expectedBuf.length !== actualBuf.length) {
    return false;
  }
  return timingSafeEqual(expectedBuf, actualBuf);
}

async function readJsonBody(
  req: IncomingMessage,
): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  if (chunks.length === 0) {
    return {};
  }
  const text = Buffer.concat(chunks).toString("utf8").trim();
  if (!text) {
    return {};
  }
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function extractTokenPayload(
  url: URL,
  body: Record<string, unknown>,
): { accessToken?: string; refreshToken?: string } {
  const readString = (key: string): string | undefined => {
    const fromBody = body[key];
    if (typeof fromBody === "string" && fromBody.trim()) {
      return fromBody.trim();
    }
    const fromQuery = url.searchParams.get(key);
    if (fromQuery && fromQuery.trim()) {
      return fromQuery.trim();
    }
    return undefined;
  };

  return {
    accessToken:
      readString("access_token") ||
      readString("accessToken") ||
      readString("token") ||
      readString("idToken"),
    refreshToken: readString("refresh_token") || readString("refreshToken"),
  };
}

function writeCorsHeaders(res: ServerResponse, origin: string): void {
  res.setHeader("Vary", "Origin");
  res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
}

export async function loginWithHoppscotchDeviceFlow(
  context: vscode.ExtensionContext,
  overrideConfig?: Partial<HoppscotchConfig>,
): Promise<HoppscotchSession> {
  const baseConfig = getHoppscotchConfig();
  const serverUrl = trimTrailingSlash(
    overrideConfig?.serverUrl || baseConfig.serverUrl,
  );
  const backendUrl = trimTrailingSlash(
    overrideConfig?.backendUrl || baseConfig.backendUrl,
  );
  const apiType =
    overrideConfig?.apiType || detectApiType(serverUrl, backendUrl);
  const firebaseApiKey =
    overrideConfig?.firebaseApiKey || baseConfig.firebaseApiKey;
  const allowedOrigin = new URL(serverUrl).origin;
  const nonce = randomBytes(32).toString("base64url");

  return new Promise<HoppscotchSession>((resolve, reject) => {
    let settled = false;
    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;

    const cleanup = (server: ReturnType<typeof createServer>) => {
      if (timeoutHandle) {
        clearTimeout(timeoutHandle);
        timeoutHandle = undefined;
      }
      server.close();
    };

    const server = createServer(async (req, res) => {
      const requestOrigin = req.headers.origin;
      if (requestOrigin !== undefined && requestOrigin !== allowedOrigin) {
        res.statusCode = 403;
        res.setHeader("Content-Type", "application/json");
        res.end(
          JSON.stringify({ status: "error", reason: "origin_forbidden" }),
        );
        return;
      }

      if (requestOrigin === allowedOrigin) {
        writeCorsHeaders(res, allowedOrigin);
      }

      if (req.method === "OPTIONS") {
        res.statusCode = 204;
        res.end();
        return;
      }

      const requestUrl = new URL(req.url || "/", "http://localhost");
      const prefix = "/callback/";
      if (!requestUrl.pathname.startsWith(prefix)) {
        res.statusCode = 204;
        res.end();
        return;
      }

      const receivedNonce = requestUrl.pathname.slice(prefix.length);
      if (!safeNonceEquals(nonce, receivedNonce)) {
        res.statusCode = 400;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ status: "error", reason: "invalid_state" }));
        return;
      }

      const body = req.method === "POST" ? await readJsonBody(req) : {};
      const payload = extractTokenPayload(requestUrl, body);

      if (!payload.accessToken) {
        res.statusCode = 400;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ status: "error", reason: "missing_token" }));
        return;
      }

      res.statusCode = 200;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ status: "ok" }));

      if (!settled) {
        settled = true;
        cleanup(server);
        try {
          let finalAccessToken = payload.accessToken;
          let firebaseRefreshToken: string | undefined;
          let refreshToken = payload.refreshToken;

          if (apiType === "cloud") {
            const exchanged = await exchangeFirebaseCustomToken(
              payload.accessToken,
              serverUrl,
              firebaseApiKey,
            );
            finalAccessToken = exchanged.idToken;
            firebaseRefreshToken = exchanged.refreshToken;
            refreshToken = undefined;
          }

          const session: HoppscotchSession = {
            accessToken: finalAccessToken,
            refreshToken,
            firebaseRefreshToken,
            expiresAt: jwtExpiresAt(finalAccessToken),
            serverUrl,
            backendUrl,
            apiType,
          };
          await saveHoppscotchSession(context, session);
          resolve(session);
        } catch (error) {
          reject(error);
        }
      }
    });

    server.on("error", (error) => {
      if (!settled) {
        settled = true;
        cleanup(server);
        reject(error);
      }
    });

    server.listen(0, "127.0.0.1", () => {
      const address = server.address() as AddressInfo | null;
      if (!address) {
        settled = true;
        cleanup(server);
        reject(new Error("Failed to bind local callback server"));
        return;
      }

      const redirectUri = `http://localhost:${address.port}/callback/${nonce}`;
      const loginUrl = `${serverUrl}/device-login?redirect_uri=${encodeURIComponent(redirectUri)}`;

      timeoutHandle = setTimeout(() => {
        if (!settled) {
          settled = true;
          cleanup(server);
          reject(new Error("Hoppscotch login timed out after 5 minutes"));
        }
      }, LOGIN_TIMEOUT_MS);

      void vscode.env.openExternal(vscode.Uri.parse(loginUrl));
    });
  });
}
