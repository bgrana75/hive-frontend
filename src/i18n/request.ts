import { cookies, headers } from "next/headers";
import { getRequestConfig } from "next-intl/server";

import { isLocale, LOCALE_COOKIE, LOCALE_HEADER, requestLocaleOf, type Locale } from "./locales";
import { loadMessages } from "./messages";

/**
 * next-intl's request config: the locale and its messages for every server-side translation and
 * formatter (`getTranslations`, `getFormatter`, and through the provider every client hook).
 *
 * The locale is the root segment `[locale]` (`next/root-params`), so a prerendered shell or a
 * `'use cache'` result that uses it is keyed by it and never shows one reader's language to another
 * (Next.js docs `functions/next-root-params.md`, "Behavior with caching directives"). Server Actions,
 * Route Handlers and the global not-found page have no locale segment; there the language is read
 * from the request: the proxy's choice (LOCALE_HEADER), else the cookie, else Accept-Language.
 * docs/I18N.md §2.
 */
export default getRequestConfig(async ({ locale: explicit }) => {
  const locale = isLocale(explicit) ? explicit : await localeOfRequest();
  return {
    locale,
    messages: await loadMessages(locale),
  };
});

async function localeOfRequest(): Promise<Locale> {
  let segment: string | undefined;
  try {
    // Imported on use: the proxy bundle reaches this file through next-intl/server, and
    // next/root-params only loads inside the app directory.
    const { locale } = await import("next/root-params");
    segment = await locale();
  } catch {
    // A Server Action or Route Handler: no route segment to read.
  }
  if (isLocale(segment)) return segment;
  const [cookieStore, headerList] = await Promise.all([cookies(), headers()]);
  const chosen = headerList.get(LOCALE_HEADER);
  return isLocale(chosen) ? chosen : requestLocaleOf(cookieStore.get(LOCALE_COOKIE)?.value, headerList.get("accept-language"));
}
