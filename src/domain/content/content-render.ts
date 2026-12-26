import "server-only";

import { renderBody, type RenderOptions, type RenderVariant } from "./content-renderer";

/** A body renderer as the DAL holds it: the body, and what only the item's row knows (its video's still). */
export type BodyRender = (body: string, extras?: Pick<RenderOptions, "leadStill" | "withoutLeadVideo">) => string;

/**
 * The content renderer as data access code calls it. Its output holds no words of the site's own,
 * so a cached render serves every language (docs/I18N.md §3).
 */
export async function getContentRenderer(variant: RenderVariant): Promise<BodyRender> {
  return (body, extras) => renderBody(body, { variant, ...extras });
}
