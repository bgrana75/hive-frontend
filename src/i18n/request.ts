import { getRequestConfig } from "next-intl/server";

import { SITE } from "@/config/site";

export default getRequestConfig(async () => {
  const locale = SITE.defaultLocale;

  return {
    locale,
    messages: (await import(`../../messages/${locale}.json`)).default,
  };
});
