"use client";

import { usePathname } from "next/navigation";
import { useLocale } from "next-intl";
import { useEffect } from "react";

import { useSession } from "@/components/auth/session-provider";
import { useContentPreferences } from "@/components/content/posting-provider";
import { pathLocale } from "@/i18n/locales";

import { readLocaleCookie, writeLocaleCookie } from "./locale-cookie";

/**
 * A logged-in user's saved language comes first (docs/I18N.md §2): when it differs from the
 * language cookie (a new device, or a change made on another one), the cookie takes it and the
 * page is loaded again in it, once. A URL that names its language is left as it is. Mounted once,
 * in the root layout; renders nothing. Reads the choice through the one viewer batch.
 */
export function LocaleSync() {
  const session = useSession();
  return session ? <SavedLocaleSync /> : null;
}

function SavedLocaleSync() {
  const { preferences, known } = useContentPreferences();
  const rendered = useLocale();
  const pathname = usePathname();
  const saved = preferences.locale;

  useEffect(() => {
    if (!known || saved === null || pathLocale(pathname) !== null || readLocaleCookie() === saved) return;
    writeLocaleCookie(saved);
    // Reload only when the cookie took (cookies blocked: no loop) and the page is in another language.
    if (readLocaleCookie() === saved && rendered !== saved) window.location.reload();
  }, [known, saved, rendered, pathname]);

  return null;
}
