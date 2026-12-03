import { test, before } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { build } from "esbuild";
import { createRequire } from "node:module";

const extensionRequire = createRequire(
  new URL("../../packages/runtime/package.json", import.meta.url),
);
let handle;
before(async () => {
  await build({
    entryPoints: [
      "apps/extension/src/features/requests/execution/mcp-session.ts",
    ],
    outfile: "test-results/mcp-integration.cjs",
    bundle: true,
    platform: "node",
    format: "cjs",
  });
  handle = createRequire(import.meta.url)(
    "../../test-results/mcp-integration.cjs",
  ).handleMcpCommand;
});
function panel() {
  const events = [];
  let dispose;
  return {
    events,
    target: {
      webview: { postMessage: (event) => events.push(event) },
      onDidDispose: (callback) => {
        dispose = callback;
      },
    },
    dispose: () => dispose?.(),
  };
}
async function listen(server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return `http://127.0.0.1:${server.address().port}`;
}
test("MCP SDK initializes a real Streamable HTTP server, discovers and calls a tool", async () => {
  const { McpServer } = extensionRequire(
    "@modelcontextprotocol/sdk/server/mcp.js",
  );
  const { StreamableHTTPServerTransport } = extensionRequire(
    "@modelcontextprotocol/sdk/server/streamableHttp.js",
  );
  const mcp = new McpServer({ name: "fixture", version: "1.0.0" });
  mcp.registerTool(
    "greeting",
    { description: "Return a greeting", inputSchema: {} },
    async () => ({ content: [{ type: "text", text: "Hello MCP" }] }),
  );
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: () => crypto.randomUUID(),
  });
  await mcp.connect(transport);
  const server = createServer(async (req, res) => {
    await transport.handleRequest(req, res);
  });
  const url = await listen(server);
  const fixture = panel();
  try {
    await handle(
      {
        action: "mcp_connect",
        requestId: "connect",
        data: {
          id: "mcp",
          url,
          config: { transport: "http", headers: {}, command: "", args: [] },
        },
      },
      fixture.target,
    );
    await waitFor(() =>
      fixture.events.some((e) => e.data.event.type === "connection.opened"),
    );
    await handle(
      {
        action: "mcp_request",
        requestId: "list",
        data: { id: "mcp", operation: { method: "tools/list" } },
      },
      fixture.target,
    );
    assert.equal(
      fixture.events.findLast((e) => e.data.event.type === "response.received")
        .data.event.value.tools[0].name,
      "greeting",
    );
    await handle(
      {
        action: "mcp_request",
        requestId: "call",
        data: {
          id: "mcp",
          operation: { method: "tools/call", name: "greeting", arguments: {} },
        },
      },
      fixture.target,
    );
    assert.equal(
      fixture.events.findLast((e) => e.data.event.type === "response.received")
        .data.event.value.content[0].text,
      "Hello MCP",
    );
    await handle(
      {
        action: "mcp_disconnect",
        requestId: "disconnect",
        data: { id: "mcp" },
      },
      fixture.target,
    );
    assert.equal(
      fixture.events.some((e) => e.data.event.type === "connection.closed"),
      true,
    );
  } finally {
    fixture.dispose();
    await mcp.close();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});

async function waitFor(predicate) {
  const deadline = Date.now() + 3000;
  while (!predicate()) {
    if (Date.now() > deadline)
      throw new Error("Timed out waiting for MCP connection");
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}
