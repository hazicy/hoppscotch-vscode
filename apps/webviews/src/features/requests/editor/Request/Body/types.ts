import type { HttpEditorRecord } from "@onapi/shared/requests/record";
import type { HttpRequestBody } from "@onapi/shared";

import type { RequestTabsItemProps } from "../types";
export type RequestBodyProps = RequestTabsItemProps & {
  apiData?: HttpEditorRecord;
  hideModeSelect?: boolean;
  value: HttpRequestBody | undefined;
  onChange: (key: "body", value: HttpRequestBody | undefined) => void;
};
