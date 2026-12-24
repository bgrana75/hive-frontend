import { DEFAULT_LOCALE, isLocale, LOCALE_COOKIE, LOCALE_COOKIE_MAX_AGE_SECONDS, negotiateLocale, type Locale } from "@/i18n/locales";

/**
 * The language cookie in the browser: the one place it is read and written client-side (the proxy
 * reads it on the server). It exists only while the reader has picked a language (docs/I18N.md §2);
 * "Automatic" removes it. It holds only the language, so it is not httpOnly; Lax, a year, Secure on
 * https.
 */
export function readLocaleCookie(): Locale | null {
  const value = document.cookie
    .split("; ")
    .find((entry) => entry.startsWith(`${LOCALE_COOKIE}=`))
    ?.slice(LOCALE_COOKIE.length + 1);
  return isLocale(value) ? value : null;
}

/** Whether any language cookie is set, a valid one or a stale one (a language no longer offered). */
export function hasLocaleCookie(): boolean {
  return document.cookie.split("; ").some((entry) => entry.startsWith(`${LOCALE_COOKIE}=`));
}

export function writeLocaleCookie(locale: Locale): void {
  document.cookie = `${LOCALE_COOKIE}=${locale}; path=/; max-age=${LOCALE_COOKIE_MAX_AGE_SECONDS}; samesite=lax${secure()}`;
}

export function clearLocaleCookie(): void {
  document.cookie = `${LOCALE_COOKIE}=; path=/; max-age=0; samesite=lax${secure()}`;
}

/**
 * The language "Automatic" gives in this browser: its preferred languages negotiated as the proxy
 * negotiates Accept-Language (the browser builds that header from the same list).
 */
export function browserLocale(): Locale {
  return negotiateLocale(navigator.languages?.join(",") || navigator.language) ?? DEFAULT_LOCALE;
}

const secure = () => (window.location.protocol === "https:" ? "; secure" : "");
