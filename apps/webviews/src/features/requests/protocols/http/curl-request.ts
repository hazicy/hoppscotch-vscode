import { httpRequestSchema } from "@onapi/shared/requests/record";
import type { ConvertedCurlRequest } from "@/features/curl/types";

export const applyCurlRequest = <
  T extends { request: import("@onapi/shared").HttpRequest },
>(
  record: T,
  converted: ConvertedCurlRequest,
) => ({ ...record, request: httpRequestSchema.parse(converted.request) });
