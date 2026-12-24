"use client";

import { usePathname } from "next/navigation";
import { useLocale } from "next-intl";
import { useEffect } from "react";

import { useSession } from "@/components/auth/session-provider";
import { useContentPreferences } from "@/components/content/posting-provider";
import { pathLocale } from "@/i18n/locales";

import { browserLocale, clearLocaleCookie, hasLocaleCookie, readLocaleCookie, writeLocaleCookie } from "./locale-cookie";

/**
 * A logged-in user's language setting comes first on every device (docs/I18N.md §2). A saved
 * language differing from the cookie (a new device, a change made on another one): the cookie takes
 * it. No saved language ("Automatic", or never chosen): a cookie left on this device is removed, so
 * the browser's language decides. Either way the page is loaded again once, only if its language
 * changes. Acts only on the account's stored choices (`confirmed`, never defaults after a failed
 * read) and never on a URL that names its language. Writes nothing to the account. Mounted once, in
 * the root layout; renders nothing.
 */
export function LocaleSync() {
  const session = useSession();
  return session ? <SavedLocaleSync /> : null;
}

function SavedLocaleSync() {
  const { preferences, confirmed } = useContentPreferences();
  const rendered = useLocale();
  const pathname = usePathname();
  const saved = preferences.locale;

  useEffect(() => {
    if (!confirmed || pathLocale(pathname) !== null) return;
    if (saved === null) {
      if (!hasLocaleCookie()) return;
      clearLocaleCookie();
      // Reload only when the cookie went (cookies blocked: no loop) and the language changes.
      if (!hasLocaleCookie() && rendered !== browserLocale()) window.location.reload();
      return;
    }
    if (readLocaleCookie() === saved) return;
    writeLocaleCookie(saved);
    if (readLocaleCookie() === saved && rendered !== saved) window.location.reload();
  }, [confirmed, saved, rendered, pathname]);

  return null;
}
