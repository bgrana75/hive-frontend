import { ImageResponse } from "next/og";

import { THEME_COLOURS } from "@/config/theme-colours";

import { brandMarkDataUrl } from "./brand-mark";
import { APP_ICONS, type AppIconName, type IconShape } from "./app-icons";

/**
 * THE app icon: every generated icon (the favicon `src/app/icon.tsx`, the Apple touch icon
 * `src/app/apple-icon.tsx` and the manifest's icons `src/app/app-icon/[variant]/route.tsx`) is drawn
 * here and nowhere else.
 *
 * The HiveBR mark (the "talking heart", `BRAND_MARK` in brand-mark.ts) in the Night theme's brand
 * pink on the Night page colour: a dark tile reads on light and dark home screens alike, and the
 * pink is the app's one signature. The mark is drawn from its one geometry as an SVG image (next/og
 * renders <img> data URLs; inline <svg> stays in the icon module).
 */

/** How much of the tile the mark may use: the whole tile less a margin; the safe circle for maskable. */
const CONTENT_SHARE: Record<IconShape, number> = { rounded: 0.74, full: 0.66, maskable: 0.56 };

function AppMark({ size, shape }: { size: number; shape: IconShape }) {
  const colours = THEME_COLOURS.night;
  const mark = Math.round(size * CONTENT_SHARE[shape]);
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: colours.background,
        borderRadius: shape === "rounded" ? size * 0.22 : 0,
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- next/og draws an <img>; there is no next/image here. */}
      <img src={brandMarkDataUrl(colours.brand, mark)} width={mark} height={mark} alt="" />
    </div>
  );
}

/** The PNG for one of the app's icons. */
export function appIconResponse(name: AppIconName): ImageResponse {
  const { size, shape } = APP_ICONS[name];
  return new ImageResponse(<AppMark size={size} shape={shape} />, { width: size, height: size });
}
