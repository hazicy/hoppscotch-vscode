import * as z from "zod";

export const protocolHeadersSchema = z.record(z.string(), z.string());

export const mcpConfigSchema = z.object({
  transport: z.enum(["http", "sse", "stdio"]).default("http"),
  headers: z.record(z.string(), z.string()).default({}),
  command: z.string().default(""),
  args: z.array(z.string()).default([]),
});
export const mcpOperationSchema = z.discriminatedUnion("method", [
  z.object({ method: z.literal("tools/list"), cursor: z.string().optional() }),
  z.object({
    method: z.literal("resources/list"),
    cursor: z.string().optional(),
  }),
  z.object({
    method: z.literal("prompts/list"),
    cursor: z.string().optional(),
  }),
  z.object({
    method: z.literal("tools/call"),
    name: z.string().min(1),
    arguments: z.record(z.string(), z.unknown()),
  }),
  z.object({ method: z.literal("resources/read"), uri: z.string().min(1) }),
  z.object({
    method: z.literal("prompts/get"),
    name: z.string().min(1),
    arguments: z.record(z.string(), z.string()),
  }),
]);
export type McpConfig = z.infer<typeof mcpConfigSchema>;

export type McpOperation = z.infer<typeof mcpOperationSchema>;
