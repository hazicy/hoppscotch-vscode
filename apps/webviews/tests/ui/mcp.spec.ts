import { test, expect, type Page } from "@playwright/test";

async function respond(
  page: Page,
  type: string,
  fields: Record<string, unknown> = {},
) {
  await page.evaluate(
    ({ type, fields }) => {
      const sent = (window as any).mcpMessages.findLast((message: any) =>
        ["mcp_connect", "mcp_request"].includes(message.action),
      );
      (window as any).mcpSequences ??= {};
      const sequence =
        ((window as any).mcpSequences[sent.requestId] ?? 0) + 1;
      (window as any).mcpSequences[sent.requestId] = sequence;
      const eventType =
        {
          connected: "connection.opened",
          result: "response.received",
        }[type] ?? type;
      const emit = (event: Record<string, unknown>, sequence: number) =>
        window.dispatchEvent(
          new MessageEvent("message", {
            data: {
              action: "protocolExecutionEvent",
              data: {
                protocolVersion: 1,
                sessionId: sent.requestId,
                targetId: "mcp-fixture",
                sequence,
                timestamp: Date.now(),
                event,
              },
            },
          }),
        );
      const protocol = "mcp";
      emit({ protocol, type: eventType, ...fields }, sequence);
      if (type === "result") {
        emit(
          { protocol, type: "execution.completed", failed: false },
          sequence + 1,
        );
        (window as any).mcpSequences[sent.requestId] = sequence + 1;
      }
    },
    { type, fields },
  );
}
test("MCP discovers tools, prepares a call, and shows invalid arguments", async ({
  page,
}) => {
  await page.goto("/?mcp");
  await page.getByRole("button", { name: "Connect" }).click();
  await respond(page, "connected", { value: {} });
  await expect(page.getByRole("status")).toContainText("Connected");
  await page.getByRole("button", { name: "Send" }).click();
  await respond(page, "result", {
    value: { tools: [{ name: "echo", description: "Echo a message" }] },
  });
  await page.getByRole("button", { name: "echo Echo a message" }).click();
  await expect(page.getByLabel("MCP method")).toHaveValue("tools/call");
  await page.getByLabel("Arguments (JSON)").fill("invalid");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  await page.getByLabel("Arguments (JSON)").fill('{"message":"hello"}');
  await page.getByRole("button", { name: "Send" }).click();
  const call = await page.evaluate(() => (window as any).mcpMessages.at(-1));
  expect(call.data.operation).toEqual({
    method: "tools/call",
    name: "echo",
    arguments: { message: "hello" },
  });
  await respond(page, "result", {
    value: { content: [{ type: "text", text: "hello" }] },
  });
  await expect(
    page.getByText('"hello"', { exact: false }).last(),
  ).toBeVisible();
});

test("MCP raw arguments survive native save and revert follows the document", async ({
  page,
}) => {
  await page.goto("/?mcp");
  await page.getByRole("tab", { name: "Settings" }).click();
  await page.getByLabel("Transport").selectOption("stdio");
  await page.getByLabel("Command", { exact: true }).fill("node");
  await page.getByLabel("Arguments (JSON array)").fill('["server.js"]');
  await page.getByRole("button", { name: "Checkpoint", exact: true }).click();
  await page.getByLabel("Arguments (JSON array)").fill('["unfinished');
  await page.getByRole("button", { name: "Native save", exact: true }).click();
  const saved = await page.evaluate(() => (window as any).mcpMessages.at(-1));
  expect(saved.data.draft.argsText).toBe('["unfinished');
  await page
    .getByRole("button", { name: "Revert document", exact: true })
    .click();
  await expect(page.getByLabel("Arguments (JSON array)")).toHaveValue(
    '["server.js"]',
  );
  await page.getByRole("tab", { name: "Headers", exact: true }).click();
  await page.getByLabel("Headers JSON").fill('{"Authorization":"test"}');
  await page
    .getByRole("button", { name: "Revert document", exact: true })
    .click();
  await expect(page.getByLabel("Headers JSON")).toHaveValue("{}");
});
test("MCP discovers additional pages and forwards the cursor", async ({
  page,
}) => {
  await page.goto("/?mcp");
  await page.getByRole("button", { name: "Connect" }).click();
  await respond(page, "connected", { value: {} });
  await page.getByRole("button", { name: "Send" }).click();
  await respond(page, "result", {
    value: { tools: [{ name: "first" }], nextCursor: "page-2" },
  });
  await page.getByRole("button", { name: "Load more" }).click();
  const request = await page.evaluate(() =>
    (window as any).mcpMessages.at(-1),
  );
  expect(request.data.operation.cursor).toBe("page-2");
  await respond(page, "result", { value: { tools: [{ name: "second" }] } });
  await expect(
    page.getByRole("button", { name: "first", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "second", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Load more" })).toHaveCount(0);
});

