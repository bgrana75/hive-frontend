import { getTranslations } from "next-intl/server";

import { THEME_BAR_COLOUR } from "@/config/theme-colours";
import { isLocale, LOCALES } from "@/i18n/locales";
import { offlinePage } from "@/lib/pwa/offline-page";

/**
 * The offline page in each language (`/en/offline`, `/pt-BR/offline`): what the service worker shows
 * when a page load fails with no network (docs/PWA.md §3). One self-contained HTML document (inline
 * style, no scripts or styles to fetch), built at build time and precached by the worker.
 */
export function generateStaticParams() {
  return LOCALES.map((locale) => ({ locale }));
}

export async function GET(_request: Request, { params }: RouteContext<"/[locale]/offline">) {
  const { locale } = await params;
  if (!isLocale(locale)) return new Response(null, { status: 404 });
  const t = await getTranslations({ locale, namespace: "Pwa.offline" });
  const html = offlinePage({ locale, title: t("title"), body: t("body"), retry: t("retry"), barColours: THEME_BAR_COLOUR });
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } });
}
