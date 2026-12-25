import type { MetadataRoute } from "next";
import { connection } from "next/server";

import { env } from "@/config/env";
import { robotsRules } from "@/domain/seo/indexing";

/**
 * robots.txt, from the indexing switch at request time (docs/SEO.md): `connection()` keeps it out
 * of the build's prerender, so a restart with the switch flipped serves the new rules without a
 * rebuild. In production Cloudflare prepends its own comment block; ours follows it, still valid.
 */
export default async function robots(): Promise<MetadataRoute.Robots> {
  await connection();
  return robotsRules(env.SEARCH_INDEXING_ENABLED);
}
