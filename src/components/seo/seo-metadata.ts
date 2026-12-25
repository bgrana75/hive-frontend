import type { Metadata } from "next";
import { getLocale } from "next-intl/server";

import { alternatesFor, type PageKind } from "@/domain/seo/alternates";
import { DEFAULT_LOCALE, isLocale } from "@/i18n/locales";

/**
 * A page's canonical link and language alternates, in the language it is rendered in: what every
 * indexable page's `generateMetadata` puts under `alternates` (docs/SEO.md "Languages"). Pages never
 * build these themselves. `path` is the page's own path without a language prefix (its query is
 * dropped by the canonical policy, `canonicalPathOf`).
 */
export async function seoAlternates(path: string, kind: PageKind): Promise<Metadata["alternates"]> {
  const locale = await getLocale();
  return alternatesFor(path, isLocale(locale) ? locale : DEFAULT_LOCALE, kind);
}
