"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useLocale } from "next-intl";
import { useState } from "react";

import { useSession } from "@/components/auth/session-provider";
import { saveContentPreferences } from "@/domain/content/content-preference.actions";
import { withoutLocale, type Locale } from "@/i18n/locales";

import { writeLocaleCookie } from "./locale-cookie";

export type SwitchLocaleActions = { save: (update: { locale: Locale }) => Promise<{ success: boolean }> };

const SERVER_ACTIONS: SwitchLocaleActions = { save: saveContentPreferences };

/**
 * Changing the site's language (docs/I18N.md §2): the choice is saved for a logged-in user first
 * (so their other devices follow it), then written to the language cookie the proxy reads, then
 * the page is loaded again, without a language in its URL, so the server renders it in the new
 * language. Every language switcher uses this; `actions` replaces the Server Action in tests.
 * Returns the switch and whether a save is running; `switchTo` resolves false when the save failed
 * (nothing changes then).
 */
export function useSwitchLocale(actions: SwitchLocaleActions = SERVER_ACTIONS) {
  const current = useLocale();
  const session = useSession();
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const [saving, setSaving] = useState(false);

  const switchTo = async (locale: Locale): Promise<boolean> => {
    if (locale === current) return true;
    if (session) {
      setSaving(true);
      const result = await actions.save({ locale }).catch(() => ({ success: false }));
      setSaving(false);
      if (!result.success) return false;
    }
    writeLocaleCookie(locale);
    // A full load: the root layout's locale changes, which a client navigation cannot do.
    window.location.assign(new URL(`${withoutLocale(pathname)}${search ? `?${search}` : ""}${window.location.hash}`, window.location.origin).href);
    return true;
  };

  return { current: current as Locale, switchTo, saving };
}
