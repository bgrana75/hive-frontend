import { getTranslations } from "next-intl/server";

import { isLocale, LOCALES } from "@/i18n/locales";
import { MANIFEST_SHORTCUTS, webManifest } from "@/lib/pwa/manifest";

/**
 * The web app manifest in each language (`/en/manifest.webmanifest`, `/pt-BR/manifest.webmanifest`),
 * linked from every page's head in that page's language (`siteMetadata`). A Route Handler rather than
 * Next's `app/manifest.ts`, which exists only once at the root and cannot know a language
 * (docs/PWA.md §2). Built at build time for every locale.
 */
export function generateStaticParams() {
  return LOCALES.map((locale) => ({ locale }));
}

export async function GET(_request: Request, { params }: RouteContext<"/[locale]/manifest.webmanifest">) {
  const { locale } = await params;
  if (!isLocale(locale)) return new Response(null, { status: 404 });
  const [metadata, pwa] = await Promise.all([getTranslations({ locale, namespace: "Metadata" }), getTranslations({ locale, namespace: "Pwa" })]);
  const manifest = webManifest(locale, {
    description: metadata("description"),
    shortcuts: Object.fromEntries(MANIFEST_SHORTCUTS.map((shortcut) => [shortcut, pwa(`shortcuts.${shortcut}`)])) as Record<
      (typeof MANIFEST_SHORTCUTS)[number],
      string
    >,
  });
  return new Response(JSON.stringify(manifest), { headers: { "Content-Type": "application/manifest+json; charset=utf-8" } });
}
