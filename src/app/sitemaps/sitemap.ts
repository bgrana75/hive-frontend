import type { MetadataRoute } from "next";

import { getSitemapEntries } from "@/domain/seo/sitemap.data";
import { ALL_SITEMAP_IDS, parseSitemapId } from "@/domain/seo/sitemap";

/**
 * The child sitemaps, `/sitemaps/sitemap/<id>.xml` (docs/SEO.md), listed by the index
 * (src/app/sitemap.xml). Every possible id exists as a route; the index names only those with URLs.
 */
export function generateSitemaps() {
  return ALL_SITEMAP_IDS.map((id) => ({ id }));
}

export default async function sitemap({ id }: { id: Promise<string> }): Promise<MetadataRoute.Sitemap> {
  const parsed = parseSitemapId(await id);
  return parsed ? getSitemapEntries(parsed) : [];
}
