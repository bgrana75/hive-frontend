import { ImageResponse } from "next/og";

import { SITE } from "@/config/site";
import { THEME_COLOURS } from "@/config/theme-colours";

import { APP_ICONS, type AppIconName, type IconShape } from "./app-icons";

/**
 * THE app icon: every generated icon (the favicon `src/app/icon.tsx`, the Apple touch icon
 * `src/app/apple-icon.tsx` and the manifest's icons `src/app/app-icon/[variant]/route.tsx`) is drawn
 * here and nowhere else.
 *
 * PLACEHOLDER: there is no logo yet (docs/PWA.md §2). This is a neutral mark: the capital letters of
 * `SITE.name` on a tile in the Night theme's card colour, with a short bar in the like colour. To use
 * the owner's real logo, replace the body of `AppMark` (for example with an `<img>` of a checked-in
 * PNG or SVG data URL); the sizes and shapes below stay as they are.
 */

/** The letters on the placeholder mark: the capitals of the site name ("HiveBR" → "HBR"). */
const MONOGRAM = SITE.name.replace(/[^A-Z]/g, "") || SITE.name.slice(0, 2);

/** How much of the tile the mark may use: the whole tile less a margin; the safe circle for maskable. */
const CONTENT_SHARE: Record<IconShape, number> = { rounded: 0.78, full: 0.72, maskable: 0.56 };

function AppMark({ size, shape }: { size: number; shape: IconShape }) {
  const colours = THEME_COLOURS.night;
  const box = size * CONTENT_SHARE[shape];
  const fontSize = box / (0.62 * Math.max(MONOGRAM.length, 2));
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        background: colours.card,
        borderRadius: shape === "rounded" ? size * 0.22 : 0,
      }}
    >
      <div
        style={{
          display: "flex",
          color: colours.foreground,
          fontSize,
          lineHeight: 1,
          letterSpacing: -fontSize * 0.04,
          // The bundled font has one weight; a stroke in the same colour makes the letters bold.
          WebkitTextStroke: `${Math.max(1, fontSize * 0.05)}px ${colours.foreground}`,
        }}
      >
        {MONOGRAM}
      </div>
      <div
        style={{
          display: "flex",
          marginTop: fontSize * 0.14,
          width: box * 0.42,
          height: Math.max(2, fontSize * 0.13),
          borderRadius: fontSize,
          background: colours.like,
        }}
      />
    </div>
  );
}

/** The PNG for one of the app's icons. */
export function appIconResponse(name: AppIconName): ImageResponse {
  const { size, shape } = APP_ICONS[name];
  return new ImageResponse(<AppMark size={size} shape={shape} />, { width: size, height: size });
}
