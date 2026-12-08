import type { HttpEditorRecord } from "@onapi/shared/requests/record";
import { TabsProps } from "@/shared/ui/base";

import { ApisBaseDataItem } from "@onapi/shared/requests/types/base";

import { GlobalParamsHeaderItem } from "@onapi/shared/project/types/index";

export type RequestTabsItemProps = {
  paramsType?: "global" | "folder" | "request" | "";
  tabType?: "header" | "query" | "restful" | "body" | "cookie" | "event";
  folderParams?: ApisBaseDataItem[];
  globalParams?: GlobalParamsHeaderItem[];
};

export interface RequestProps {
  apiData: HttpEditorRecord;
  requestData: import("@onapi/shared").HttpRequest;
  onItemChange: (item: HttpEditorRecord) => void;
  onRequestDataChange: (request: import("@onapi/shared").HttpRequest) => void;
  includesTabs?: string[];
  extra?: TabsProps["items"];
  tabOptions?: TabsProps;
  tabBarExtraContent?: import("react").ReactNode;
  direction?: import("@onapi/shared/types/common").DirectionType;
  id?: string;
}
