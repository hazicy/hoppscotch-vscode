import { initReactI18next } from "react-i18next";

import i18n from "i18next";
import { language } from "@onapi/shared/locale/language";

import en from "@onapi/shared/locale/en_US.json";
import cn from "@onapi/shared/locale/zh_CN.json";

const resources = {
  "zh-cn": {
    translation: cn,
  },
  en: {
    translation: en,
  },
};

i18n.use(initReactI18next).init({
  resources,
  initAsync: false,
  lowerCaseLng: true,
  fallbackLng: "en",
  lng: language,
  interpolation: {
    escapeValue: false, // Prevent escaping
  },
});

export default i18n;
