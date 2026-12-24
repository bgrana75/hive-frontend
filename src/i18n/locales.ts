/**
 * The languages the site speaks, and how a request's language is chosen. Pure: the proxy, the
 * request config, next.config.ts and the browser all read it. Adding a language is one entry in
 * LOCALES plus its messages file (`messages/<locale>.json`, kept complete by
 * `messages/messages.test.ts`); docs/I18N.md.
 *
 * How the language reaches a page (docs/I18N.md §2): every page lives under the root segment
 * `src/app/[locale]`, so each language has its own prerendered shells and its own `'use cache'`
 * entries (the root param is part of their key). Public URLs carry no language: the proxy reads
 * the reader's choice (LOCALE_COOKIE, else Accept-Language) and rewrites `/x` to `/<locale>/x`
 * inside the server; English needs no rewrite at all (next.config.ts maps every unprefixed path to
 * `/en`). A URL that starts with a locale (`/pt-BR/snaps`) names its language explicitly.
 */

// Relative imports only: next.config.ts imports this file before path aliases exist.

export const LOCALES = ["en", "pt-BR", "es"] as const;
export type Locale = (typeof LOCALES)[number];

/** English: the site's first language, and the answer when nothing else matches. */
export const DEFAULT_LOCALE: Locale = "en";

/**
 * The cookie the language switcher sets (and the viewer batch, from a logged-in user's saved
 * choice). Its name is next-intl's convention. A year; readable by the browser on purpose: it holds
 * nothing but the language.
 */
export const LOCALE_COOKIE = "NEXT_LOCALE";
export const LOCALE_COOKIE_MAX_AGE_SECONDS = 365 * 24 * 60 * 60;

/**
 * The request header the proxy sets to the language it chose, for the one page without a locale
 * segment: the global not-found page (src/app/global-not-found.tsx).
 */
export const LOCALE_HEADER = "x-hivebr-locale";

/**
 * The reader's language setting: a language they picked, or "auto" (no choice: the browser's
 * Accept-Language decides on every request; nothing is stored, no cookie). The default.
 */
export const AUTO_LOCALE = "auto";
export type LocaleChoice = Locale | typeof AUTO_LOCALE;

export const isLocale = (value: unknown): value is Locale => typeof value === "string" && (LOCALES as readonly string[]).includes(value);

/** The language a URL path names in its first segment (`/pt-BR/snaps` → "pt-BR"), else null. */
export function pathLocale(pathname: string): Locale | null {
  const first = pathname.split("/")[1];
  return isLocale(first) ? first : null;
}

/** The path without a leading locale segment (`/pt-BR/snaps` → `/snaps`, `/pt-BR` → `/`). */
export function withoutLocale(pathname: string): string {
  const locale = pathLocale(pathname);
  if (!locale) return pathname;
  const rest = pathname.slice(locale.length + 1);
  return rest === "" ? "/" : rest;
}

/**
 * The best of our locales for an Accept-Language header, or null when none fits. Ranges are taken
 * by quality (q=0 refused); a range matches a locale exactly ("pt-br" → pt-BR) or by language
 * ("pt", "pt-PT" → pt-BR, "en-GB" → en). "*" matches nothing: no preference is not a choice.
 */
export function negotiateLocale(acceptLanguage: string | null | undefined): Locale | null {
  if (!acceptLanguage) return null;
  const ranges = acceptLanguage
    .split(",")
    .slice(0, 20)
    .map((part, index) => {
      const [tag = "", ...params] = part.trim().split(";");
      const q = params.map((param) => param.trim()).find((param) => param.startsWith("q="));
      const quality = q === undefined ? 1 : Number(q.slice(2));
      return { tag: tag.trim().toLowerCase(), quality: Number.isFinite(quality) ? quality : 0, index };
    })
    .filter((range) => range.tag !== "" && range.tag !== "*" && range.quality > 0)
    .sort((a, b) => b.quality - a.quality || a.index - b.index);
  for (const { tag } of ranges) {
    const exact = LOCALES.find((locale) => locale.toLowerCase() === tag);
    if (exact) return exact;
    const language = tag.split("-")[0];
    const sameLanguage = LOCALES.find((locale) => locale.toLowerCase().split("-")[0] === language);
    if (sameLanguage) return sameLanguage;
  }
  return null;
}

/**
 * The language for a request whose URL does not name one: the cookie (the switcher, or a logged-in
 * user's saved choice synced into it), else the browser's Accept-Language, else English.
 */
export function requestLocaleOf(cookie: string | null | undefined, acceptLanguage: string | null | undefined): Locale {
  if (isLocale(cookie)) return cookie;
  return negotiateLocale(acceptLanguage) ?? DEFAULT_LOCALE;
}
