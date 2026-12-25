import { serializeJsonLd, type JsonLd as JsonLdData } from "@/domain/seo/json-ld";

/**
 * The one place structured data reaches a page (docs/SEO.md): a JSON-LD script, escaped by
 * `serializeJsonLd` so user text inside it can never end the script. Server only; the data comes
 * from the builders in src/domain/seo/json-ld.ts.
 */
export function JsonLd({ data }: { data: JsonLdData }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }} />;
}
