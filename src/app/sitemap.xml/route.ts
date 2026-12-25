import { countSitemapPosts } from "@/domain/seo/sitemap.data";
import { listedSitemapIds, sitemapIndexXml } from "@/domain/seo/sitemap";

/**
 * The sitemap index (`/sitemap.xml`, docs/SEO.md): every child sitemap that holds URLs. Next's
 * `generateSitemaps` writes no index, so this Route Handler does; the count it needs is cached in
 * the DAL for an hour.
 */
export async function GET(): Promise<Response> {
  const xml = sitemapIndexXml(listedSitemapIds(await countSitemapPosts()));
  return new Response(xml, { headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=0, must-revalidate" } });
}
