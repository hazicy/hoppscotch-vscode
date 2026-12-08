import type { HttpEditorRecord } from "@onapi/shared/requests/record";
import { useMemoizedFn } from "ahooks";
import { GraphQLChangeFuncType } from "@onapi/shared/requests/types/graphql";
import GraphQLQueryContext from "./graphql-query-context";
import GraphQLQueryEditor from "./GraphQLQueryEditor";

interface Props {
  requestData: HttpEditorRecord["request"];
  apiData: HttpEditorRecord;
  id: string;
  onChange: GraphQLChangeFuncType<HttpEditorRecord>;
}

export default function GraphQLQuery({
  requestData,
  apiData,
  onChange,
}: Props) {
  const update = useMemoizedFn(
    (body: import("@onapi/shared").HttpRequestBody) =>
      onChange("request", { ...requestData, body }),
  );
  return (
    <GraphQLQueryContext.Provider value={{ apiData, onChange }}>
      <GraphQLQueryEditor
        data={{ ...requestData.body, mode: "graphql" }}
        onChange={update}
      />
    </GraphQLQueryContext.Provider>
  );
}
