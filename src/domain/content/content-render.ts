import "server-only";

import { renderBody, type RenderVariant } from "./content-renderer";

/**
 * The content renderer as data access code calls it. Its output holds no words of the site's own,
 * so a cached render serves every language (docs/I18N.md §3).
 */
export async function getContentRenderer(variant: RenderVariant): Promise<(body: string) => string> {
  return (body) => renderBody(body, { variant });
}
