import type { HoppGQLRequest } from "@hoppscotch/data";

export function encodeGraphQLBody(
  request: HoppGQLRequest,
  resolve: (value: string) => string,
): string {
  const variables = resolve(request.variables).trim();
  const parsed: unknown = variables ? JSON.parse(variables) : undefined;
  if (
    parsed !== undefined &&
    (parsed === null || typeof parsed !== "object" || Array.isArray(parsed))
  ) {
    throw new Error("GraphQL variables must be a JSON object");
  }
  return JSON.stringify({ query: resolve(request.query), variables: parsed });
}
