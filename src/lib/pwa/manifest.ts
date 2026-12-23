import type { MetadataRoute } from "next";

import { APP_ICONS, appIconUrl, MANIFEST_ICONS, type ManifestIcon } from "@/components/brand/app-icons";
import { DEFAULT_THEME } from "@/components/theme/theme";
import { routes } from "@/config/routes";
import { SITE } from "@/config/site";
import { THEME_BAR_COLOUR, THEME_COLOURS } from "@/config/theme-colours";
import type { Locale } from "@/i18n/locales";

/** The app shortcuts (long-press on the home screen icon), in order. */
export const MANIFEST_SHORTCUTS = ["posts", "snaps", "create", "notifications"] as const;
export type ManifestShortcut = (typeof MANIFEST_SHORTCUTS)[number];

const SHORTCUT_URL: Record<ManifestShortcut, string> = {
  posts: routes.home(),
  snaps: routes.snaps(),
  create: routes.createPost(),
  notifications: routes.alerts(),
};

const iconSizes = (variant: ManifestIcon) => `${APP_ICONS[variant].size}x${APP_ICONS[variant].size}`;

/** The manifest's URL for a language (`src/app/[locale]/manifest.webmanifest/route.ts`), linked from every page's head. */
export const manifestUrl = (locale: Locale) => `/${locale}/manifest.webmanifest`;

/**
 * The installed app's identity and its start page. `id`, `start_url` and `scope` are the same in
 * every language, so installing from an English or a Portuguese page is the same app, and the start
 * page is the unprefixed home: the proxy serves it in the reader's language (the language cookie,
 * else the device's languages) exactly as in a browser tab (docs/PWA.md §2).
 */
export const APP_START = { id: "/", start_url: "/", scope: "/" } as const;

export interface ManifestText {
  description: string;
  shortcuts: Record<ManifestShortcut, string>;
}

/**
 * The web app manifest in one language. Colours come from the theme tokens (the default theme,
 * Night: the manifest cannot follow a choice stored in the browser); the theme-color meta follows
 * the reader's theme once the page runs (src/components/theme).
 */
export function webManifest(locale: Locale, text: ManifestText): MetadataRoute.Manifest {
  return {
    ...APP_START,
    name: SITE.name,
    short_name: SITE.name,
    description: text.description,
    lang: locale,
    dir: "ltr",
    display: "standalone",
    // Not locked: tablets in landscape and sideways video stay possible; phones are used upright anyway.
    orientation: "any",
    theme_color: THEME_BAR_COLOUR[DEFAULT_THEME],
    background_color: THEME_COLOURS[DEFAULT_THEME].background,
    categories: ["social", "news"],
    icons: MANIFEST_ICONS.map((variant) => ({
      src: appIconUrl(variant),
      sizes: iconSizes(variant),
      type: "image/png",
      purpose: variant === "maskable-512" ? "maskable" : "any",
    })),
    shortcuts: MANIFEST_SHORTCUTS.map((shortcut) => ({
      name: text.shortcuts[shortcut],
      url: SHORTCUT_URL[shortcut],
      icons: [{ src: appIconUrl("192"), sizes: iconSizes("192"), type: "image/png" }],
    })),
  };
}
