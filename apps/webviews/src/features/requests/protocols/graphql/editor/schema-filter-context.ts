import { createContext } from "react";

import { FilterDataType } from "@onapi/shared/requests/types/graphql";

type Props = {
  filterData: FilterDataType;
  setFilterData: React.Dispatch<FilterDataType>;
  refreshCheck: (d: FilterDataType) => void;
};

const SchemaFilterContext = createContext<Props>({
  filterData: {},
  setFilterData: function () {},
  refreshCheck: function () {},
});

export default SchemaFilterContext;
