import { THEME_BAR_COLOUR } from "@/config/theme-colours";
import { LOCALES, type Locale } from "@/i18n/locales";
import { postViewScript } from "@/components/post/post-view";
import { INSTALL_CAPTURE_SCRIPT } from "@/components/pwa/install-state";
import { OFFLINE_PAGE_SCRIPT, OFFLINE_PAGE_STYLE } from "@/lib/pwa/offline-page";
import { themeScript } from "@/components/theme/theme";

/**
 * Every inline script a page can carry, the ONE list: the document renders them (`InlineScript`)
 * and the Content-Security-Policy allows exactly these by hash (src/domain/security), so a change to
 * one changes both. Fixed texts only: a script built per request could not be hashed ahead.
 */
export const DOCUMENT_SCRIPTS = {
  /** The remembered theme and its bar colour, before the first paint (src/components/theme). */
  theme: themeScript(THEME_BAR_COLOUR),
  /** The posts feed's remembered view (Card / Compact), before the first paint. */
  postView: postViewScript(),
  /** Keeps the browser's install prompt for the install entry (docs/PWA.md). */
  installCapture: INSTALL_CAPTURE_SCRIPT,
} as const;

/** The global not-found page's language (it has no locale segment to render `<html lang>` from). */
export const langScript = (locale: Locale): string => `document.documentElement.lang=${JSON.stringify(locale)}`;

/** Every inline script text: the document's, each language's, and the offline page's (src/lib/pwa/offline-page.ts). */
export const ALL_DOCUMENT_SCRIPTS: readonly string[] = [...Object.values(DOCUMENT_SCRIPTS), ...LOCALES.map(langScript), OFFLINE_PAGE_SCRIPT];

/** Every inline `<style>` text we write ourselves: the offline page's (it is one self-contained document). */
export const ALL_DOCUMENT_STYLES: readonly string[] = [OFFLINE_PAGE_STYLE];
