"use client";

import { usePathname } from "next/navigation";
import { useLocale } from "next-intl";
import { useState, useSyncExternalStore } from "react";

import { useSession } from "@/components/auth/session-provider";
import { useContentPreferences } from "@/components/content/posting-provider";
import { saveContentPreferences } from "@/domain/content/content-preference.actions";
import { AUTO_LOCALE, pathLocale, withoutLocale, type Locale, type LocaleChoice } from "@/i18n/locales";

import { browserLocale, clearLocaleCookie, readLocaleCookie, writeLocaleCookie } from "./locale-cookie";

export type SwitchLocaleActions = { save: (update: { locale: Locale | null }) => Promise<{ success: boolean }> };

const SERVER_ACTIONS: SwitchLocaleActions = { save: saveContentPreferences };

// The cookie only changes right before a full page load, so there is nothing to subscribe to.
const noSubscription = () => () => {};

/**
 * The reader's language setting and how to change it (docs/I18N.md §2). `choice` is what they
 * picked, or "auto": a logged-in user's saved choice once it is read, else this browser's cookie.
 * `automatic` is the language "auto" gives here: the language the page was rendered in when nothing
 * fixed it (exactly what the proxy negotiated), else this browser's preferred languages.
 *
 * `switchTo` saves a logged-in user's choice first (null for "auto", so every device follows), then
 * writes or removes the cookie the proxy reads, then loads the page again without a language in its
 * URL, so the server renders it in the new language. Every language switcher uses this; `actions`
 * replaces the Server Action in tests. It resolves false when the save failed (nothing changes then).
 */
export function useSwitchLocale(actions: SwitchLocaleActions = SERVER_ACTIONS) {
  const rendered = useLocale() as Locale;
  const session = useSession();
  const { preferences, confirmed } = useContentPreferences();
  const pathname = usePathname();
  const [saving, setSaving] = useState(false);
  // Before hydration the cookie is unknown: "auto", the setting of nearly every reader.
  const cookie = useSyncExternalStore(noSubscription, readLocaleCookie, () => null);
  const browser = useSyncExternalStore(noSubscription, browserLocale, () => null);

  const choice: LocaleChoice = (session && confirmed ? preferences.locale : cookie) ?? AUTO_LOCALE;
  const automatic: Locale = choice === AUTO_LOCALE && pathLocale(pathname) === null ? rendered : (browser ?? rendered);

  const switchTo = async (next: LocaleChoice): Promise<boolean> => {
    if (next === choice) return true;
    const locale = next === AUTO_LOCALE ? null : next;
    if (session) {
      setSaving(true);
      const result = await actions.save({ locale }).catch(() => ({ success: false }));
      setSaving(false);
      if (!result.success) return false;
    }
    if (locale === null) clearLocaleCookie();
    else writeLocaleCookie(locale);
    // A full load: the root layout's locale changes, which a client navigation cannot do.
    // The query is read at the pick, not with useSearchParams: that hook would hold every page's shell back.
    window.location.assign(new URL(`${withoutLocale(pathname)}${window.location.search}${window.location.hash}`, window.location.origin).href);
    return true;
  };

  return { choice, automatic, switchTo, saving };
}
