import type { EditorRecord } from "@onapi/shared/requests/record";
import type { HttpProjectConfig } from "@onapi/shared";
import { create } from "@/shared/state/store";

import { EnvList } from "@onapi/shared/environment/types/index";
import { IDataModel } from "@/features/schemas/types";

type State = {
  previewData: {
    http?: HttpProjectConfig;
    apis: EditorRecord[];
    models: IDataModel[];
    envs: EnvList;
  };
  previewSelectData: {
    apis: string[];
    models: string[];
    envs: string[];
    apiHalfs?: string[];
    modelHalfs?: string[];
  };
  preview: boolean;
  previewLoading: boolean;
};

type Action = {
  updatePreviewData: (previewData: State["previewData"]) => void;
  updatePreviewSelectData: (
    previewSelectData: State["previewSelectData"],
  ) => void;

  updatePreview: (preview: State["preview"]) => void;
  updatePreviewLoading: (previewLoading: State["previewLoading"]) => void;
};

const useImportData = create<State & Action>()((set) => ({
  previewData: {
    apis: [],
    models: [],
    envs: [],
  },
  previewSelectData: {
    apis: [],
    models: [],
    envs: [],
  },
  preview: false,
  previewLoading: false,

  updatePreviewData: (previewData) => set(() => ({ previewData })),
  updatePreviewSelectData: (previewSelectData) =>
    set(() => ({ previewSelectData })),
  updatePreview: (preview) => set(() => ({ preview })),
  updatePreviewLoading: (previewLoading) => set(() => ({ previewLoading })),
}));

export default useImportData;
