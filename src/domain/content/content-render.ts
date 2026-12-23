import "server-only";

import { getTranslations } from "next-intl/server";

import { SITE } from "@/config/site";

import { renderBody, type RenderVariant } from "./content-renderer";

/**
 * The content renderer as data access code calls it: `renderBody` with the words it needs from the
 * messages file. Kept apart from the renderer so the renderer stays a pure, testable function.
 * The locale is passed explicitly, so this works inside `'use cache'` functions (no request data).
 */
export async function getContentRenderer(variant: RenderVariant): Promise<(body: string) => string> {
  const t = await getTranslations({ locale: SITE.defaultLocale, namespace: "Content" });
  return (body) =>
    renderBody(body, { variant, playLabel: (provider) => t("playVideo", { provider }), openLabel: (provider) => t("openOn", { provider }) });
}
