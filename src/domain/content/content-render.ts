import "server-only";

import { renderBody, type BodyRender, type RenderVariant } from "./content-renderer";

export type { BodyRender };

/**
 * The content renderer as data access code calls it. Its output holds no words of the site's own,
 * so a cached render serves every language (docs/I18N.md §3).
 */
export async function getContentRenderer(variant: RenderVariant): Promise<BodyRender> {
  return (body, extras) => renderBody(body, { variant, ...extras });
}
