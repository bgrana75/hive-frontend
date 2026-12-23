import { appIconResponse } from "@/components/brand/app-icon";
import { isManifestIcon, MANIFEST_ICONS } from "@/components/brand/app-icons";

/**
 * The web app manifest's icons (`/app-icon/192`, `/app-icon/512`, `/app-icon/maskable-512`), drawn
 * by the one app icon (src/components/brand/app-icon.tsx) and built at build time. Outside the
 * `[locale]` segment and the proxy: an icon has no language.
 */
export function generateStaticParams() {
  return MANIFEST_ICONS.map((variant) => ({ variant }));
}

export async function GET(_request: Request, { params }: RouteContext<"/app-icon/[variant]">) {
  const { variant } = await params;
  if (!isManifestIcon(variant)) return new Response(null, { status: 404 });
  return appIconResponse(variant);
}
