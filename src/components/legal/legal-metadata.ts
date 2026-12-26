import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { seoAlternates } from "@/components/seo/seo-metadata";
import { legalPath, type LegalDocumentId } from "@/config/legal";

import { LEGAL_VALUES } from "./legal-links";

/** A legal page's metadata: its title and description in the reader's language, indexable, as a `localised` landing page (docs/SEO.md §4). */
export async function legalMetadata(document: LegalDocumentId): Promise<Metadata> {
  const t = await getTranslations("Legal");
  return {
    title: t(`${document}.title`),
    description: t(`${document}.description`, LEGAL_VALUES),
    alternates: await seoAlternates(legalPath(document), "localised"),
  };
}
