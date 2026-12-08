export interface CodeLanguageVariant {
  key: string;
}

export interface CodeLanguage {
  key: string;
  label: string;
  syntax_mode: string;
  variants: CodeLanguageVariant[];
}

export interface CodegenHeader {
  key: string;
  value: string;
  disabled?: boolean;
}

export interface CodegenFormField {
  key: string;
  value?: string;
  src?: string | string[];
  type?: string;
  disabled?: boolean;
}

export interface CodegenRequestInput {
  method?: string;
  url?:
    | string
    | {
        raw?: string;
        protocol?: string;
        host?: string | string[];
        port?: string;
        path?: string | string[];
        query?:
          | string
          | Array<{ key?: string | null; value?: string | null; disabled?: boolean }>;
        toString?: () => string;
      };
  header?: string | Array<{ key?: string; value?: unknown; disabled?: boolean }>;
  body?: {
    mode?: string;
    raw?: string;
    urlencoded?: Array<{
      key?: string | null;
      value?: unknown;
      disabled?: boolean;
    }>;
    formdata?: Array<{
      key?: string | null;
      value?: unknown;
      src?: string | string[] | null;
      type?: string;
      disabled?: boolean;
    }>;
    graphql?: {
      query?: string;
      variables?: string | Record<string, unknown>;
    };
  };
  toJSON?: () => Record<string, any>;
}

const CODE_LANGUAGES: CodeLanguage[] = [
  {
    key: "curl",
    label: "cURL",
    syntax_mode: "shell",
    variants: [{ key: "cURL" }],
  },
  {
    key: "javascript",
    label: "JavaScript",
    syntax_mode: "javascript",
    variants: [{ key: "Fetch" }],
  },
  {
    key: "nodejs",
    label: "NodeJs",
    syntax_mode: "javascript",
    variants: [{ key: "Axios" }, { key: "Fetch" }],
  },
  {
    key: "python",
    label: "Python",
    syntax_mode: "python",
    variants: [{ key: "Requests" }],
  },
  {
    key: "go",
    label: "Go",
    syntax_mode: "go",
    variants: [{ key: "Native" }],
  },
  {
    key: "http",
    label: "HTTP",
    syntax_mode: "http",
    variants: [{ key: "HTTP" }],
  },
];

export const getCodeLanguages = (): CodeLanguage[] => CODE_LANGUAGES;

export function selectCodeLanguage(language?: string, variant?: string) {
  const languages = getCodeLanguages();
  const aliases: Record<string, string> = { node: "nodejs", shell: "curl" };
  const key =
    language === "shell" && variant !== "curl"
      ? "shell"
      : aliases[language || ""] || language;
  const target = languages.find((item) => item.key === key);
  const choice = target?.variants.find(
    (item) => item.key.toLowerCase() === variant?.toLowerCase(),
  );
  if (target && choice) {
    return {
      language: target.key,
      variant: choice.key,
      syntax: ["curl", "shell"].includes(target.key)
        ? "shell"
        : target.syntax_mode,
    };
  }
  return { language: "curl", variant: "cURL", syntax: "sh" };
}

function stripFragment(rawUrl: string): string {
  const hashIndex = rawUrl.indexOf("#");
  return hashIndex >= 0 ? rawUrl.slice(0, hashIndex) : rawUrl;
}

function normalizeUrl(url: CodegenRequestInput["url"]): string {
  if (!url) {
    return "";
  }
  if (typeof url === "string") {
    return stripFragment(url);
  }
  if (typeof url.raw === "string" && url.raw) {
    return stripFragment(url.raw);
  }
  if (typeof url.toString === "function") {
    const str = url.toString();
    if (str && str !== "[object Object]") {
      return stripFragment(str);
    }
  }
  const protocol = url.protocol ? `${url.protocol}://` : "";
  const host = Array.isArray(url.host) ? url.host.join(".") : url.host || "";
  const port = url.port ? `:${url.port}` : "";
  const path = Array.isArray(url.path)
    ? `/${url.path.join("/")}`
    : url.path || "";
  const query = Array.isArray(url.query)
    ? url.query
        .filter((q) => q && !q.disabled && q.key)
        .map((q) => `${q.key}=${q.value ?? ""}`)
        .join("&")
    : "";
  return stripFragment(`${protocol}${host}${port}${path}${query ? `?${query}` : ""}`);
}

interface NormalizedRequest {
  method: string;
  url: string;
  headers: Array<{ key: string; value: string }>;
  bodyMode?: string;
  rawBody?: string;
  formData: Array<{ key: string; value: string; isFile: boolean }>;
  urlEncoded: Array<{ key: string; value: string }>;
}

function normalizeRequest(source: CodegenRequestInput): NormalizedRequest {
  const raw: CodegenRequestInput =
    typeof source?.toJSON === "function" ? source.toJSON() : source || {};
  const method = (raw.method || "GET").toUpperCase();
  const url = normalizeUrl(raw.url);
  const headers: Array<{ key: string; value: string }> = Array.isArray(raw.header)
    ? raw.header
        .filter((h) => h && !h.disabled && h.key)
        .map((h) => ({ key: String(h.key), value: String(h.value ?? "") }))
    : [];

  const body = raw.body;
  const bodyMode = body?.mode;
  let rawBody: string | undefined;
  const formData: Array<{ key: string; value: string; isFile: boolean }> = [];
  const urlEncoded: Array<{ key: string; value: string }> = [];

  if (bodyMode === "raw" && typeof body?.raw === "string") {
    rawBody = body.raw;
  } else if (bodyMode === "graphql" && body?.graphql) {
    let variables: unknown = {};
    if (typeof body.graphql.variables === "string") {
      try {
        variables = body.graphql.variables.trim()
          ? JSON.parse(body.graphql.variables)
          : {};
      } catch {
        variables = body.graphql.variables;
      }
    } else if (body.graphql.variables && typeof body.graphql.variables === "object") {
      variables = body.graphql.variables;
    }
    rawBody = JSON.stringify({
      query: body.graphql.query || "",
      variables,
    });
    if (!headers.some((h) => h.key.toLowerCase() === "content-type")) {
      headers.push({ key: "Content-Type", value: "application/json" });
    }
  } else if (bodyMode === "formdata" && Array.isArray(body?.formdata)) {
    for (const field of body.formdata) {
      if (!field || field.disabled || !field.key) {
        continue;
      }
      if (field.type === "file") {
        const src = Array.isArray(field.src) ? field.src[0] : field.src;
        formData.push({
          key: String(field.key),
          value: String(src ?? ""),
          isFile: true,
        });
      } else {
        formData.push({
          key: String(field.key),
          value: String(field.value ?? ""),
          isFile: false,
        });
      }
    }
  } else if (bodyMode === "urlencoded" && Array.isArray(body?.urlencoded)) {
    for (const field of body.urlencoded) {
      if (!field || field.disabled || !field.key) {
        continue;
      }
      urlEncoded.push({
        key: String(field.key),
        value: String(field.value ?? ""),
      });
    }
  }

  return { method, url, headers, bodyMode, rawBody, formData, urlEncoded };
}

function shellEscape(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

function generateCurl(req: NormalizedRequest): string {
  const parts: string[] = [`curl --location --request ${req.method} ${shellEscape(req.url)}`];
  for (const h of req.headers) {
    parts.push(`--header ${shellEscape(`${h.key}: ${h.value}`)}`);
  }
  if (req.formData.length > 0) {
    for (const f of req.formData) {
      const val = f.isFile ? `@${f.value}` : f.value;
      parts.push(`--form ${shellEscape(`${f.key}=${val}`)}`);
    }
  } else if (req.urlEncoded.length > 0) {
    for (const f of req.urlEncoded) {
      parts.push(`--data-urlencode ${shellEscape(`${f.key}=${f.value}`)}`);
    }
  } else if (req.rawBody !== undefined) {
    parts.push(`--data-raw ${shellEscape(req.rawBody)}`);
  }
  return parts.join(" \\\n  ");
}

function generateFetch(req: NormalizedRequest): string {
  const headersObj = Object.fromEntries(req.headers.map((h) => [h.key, h.value]));
  const options: Record<string, unknown> = { method: req.method };
  if (req.headers.length > 0) {
    options.headers = headersObj;
  }
  if (req.rawBody !== undefined) {
    options.body = req.rawBody;
  }
  return `const response = await fetch(${JSON.stringify(req.url)}, ${JSON.stringify(options, null, 2)});\nconst data = await response.text();\nconsole.log(data);`;
}

function generateAxios(req: NormalizedRequest): string {
  const config: Record<string, unknown> = {
    method: req.method.toLowerCase(),
    url: req.url,
  };
  if (req.headers.length > 0) {
    config.headers = Object.fromEntries(req.headers.map((h) => [h.key, h.value]));
  }
  if (req.rawBody !== undefined) {
    config.data = req.rawBody;
  }
  return `import axios from "axios";\n\nconst response = await axios(${JSON.stringify(config, null, 2)});\nconsole.log(response.data);`;
}

function generatePythonRequests(req: NormalizedRequest): string {
  const lines = ["import requests", "", `url = ${JSON.stringify(req.url)}`];
  if (req.headers.length > 0) {
    lines.push(
      `headers = ${JSON.stringify(Object.fromEntries(req.headers.map((h) => [h.key, h.value])), null, 2)}`,
    );
  }
  if (req.rawBody !== undefined) {
    lines.push(`payload = ${JSON.stringify(req.rawBody)}`);
  }
  const args = [JSON.stringify(req.method), "url"];
  if (req.headers.length > 0) {
    args.push("headers=headers");
  }
  if (req.rawBody !== undefined) {
    args.push("data=payload");
  }
  lines.push(`response = requests.request(${args.join(", ")})`);
  lines.push("print(response.text)");
  return lines.join("\n");
}

function generateGoNative(req: NormalizedRequest): string {
  const bodyExpr =
    req.rawBody !== undefined
      ? `strings.NewReader(${JSON.stringify(req.rawBody)})`
      : "nil";
  const headerLines = req.headers
    .map((h) => `  req.Header.Add(${JSON.stringify(h.key)}, ${JSON.stringify(h.value)})`)
    .join("\n");
  return [
    "package main",
    "",
    'import ("fmt"; "io"; "net/http"; "strings")',
    "",
    "func main() {",
    `  req, _ := http.NewRequest(${JSON.stringify(req.method)}, ${JSON.stringify(req.url)}, ${bodyExpr})`,
    headerLines,
    "  res, _ := http.DefaultClient.Do(req)",
    "  defer res.Body.Close()",
    "  body, _ := io.ReadAll(res.Body)",
    "  fmt.Println(string(body))",
    "}",
  ]
    .filter(Boolean)
    .join("\n");
}

function generateHttpRaw(req: NormalizedRequest): string {
  let path = req.url;
  let host = "";
  try {
    const parsed = new URL(req.url);
    path = `${parsed.pathname}${parsed.search}`;
    host = parsed.host;
  } catch {
    // Keep raw url when unparseable.
  }
  const lines = [`${req.method} ${path || "/"} HTTP/1.1`];
  if (host && !req.headers.some((h) => h.key.toLowerCase() === "host")) {
    lines.push(`Host: ${host}`);
  }
  for (const h of req.headers) {
    lines.push(`${h.key}: ${h.value}`);
  }
  if (req.rawBody !== undefined) {
    lines.push("", req.rawBody);
  }
  return lines.join("\n");
}

export async function generateRequestCode(
  source: CodegenRequestInput,
  language: string,
  variant: string,
): Promise<string> {
  const langKey = language.toLowerCase();
  const variantKey = variant.toLowerCase();
  const req = normalizeRequest(source);

  if (langKey === "curl" && variantKey === "curl") {
    return generateCurl(req);
  }
  if (
    (langKey === "javascript" || langKey === "nodejs") &&
    variantKey === "fetch"
  ) {
    return generateFetch(req);
  }
  if (langKey === "nodejs" && variantKey === "axios") {
    return generateAxios(req);
  }
  if (langKey === "python" && variantKey === "requests") {
    return generatePythonRequests(req);
  }
  if (langKey === "go" && variantKey === "native") {
    return generateGoNative(req);
  }
  if (langKey === "http" && variantKey === "http") {
    return generateHttpRaw(req);
  }
  throw new Error(`Unsupported code generator: ${language}/${variant}`);
}
