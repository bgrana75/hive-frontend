/**
 * The app's icons: names, sizes, shapes and the manifest icons' URLs. Pure, so the manifest and the
 * service worker can name them without loading the renderer (`app-icon.tsx`, which draws them).
 */

/** The icons the app ships: where each is used, its pixel size and its shape. */
export const APP_ICONS = {
  /** The browser tab (`<link rel="icon">`). Rounded tile. */
  favicon: { size: 32, shape: "rounded" },
  /** iOS home screen (`apple-touch-icon`). Full bleed: iOS rounds the corners itself. */
  apple: { size: 180, shape: "full" },
  /** Manifest icons, purpose "any": Android launcher fallback, install dialogs, desktop. */
  "192": { size: 192, shape: "rounded" },
  "512": { size: 512, shape: "rounded" },
  /** Manifest icon, purpose "maskable": full bleed, the mark inside the central 80% safe circle. */
  "maskable-512": { size: 512, shape: "maskable" },
} as const satisfies Record<string, { size: number; shape: IconShape }>;

export type AppIconName = keyof typeof APP_ICONS;
export type IconShape = "rounded" | "full" | "maskable";

/** The manifest's icons, as variants of the app-icon route. */
export const MANIFEST_ICONS = ["192", "512", "maskable-512"] as const satisfies readonly AppIconName[];
export type ManifestIcon = (typeof MANIFEST_ICONS)[number];

export const isManifestIcon = (value: string): value is ManifestIcon => (MANIFEST_ICONS as readonly string[]).includes(value);

/** Where each manifest icon is served (`src/app/app-icon/[variant]/route.tsx`). */
export const appIconUrl = (variant: ManifestIcon) => `/app-icon/${variant}`;

/** The Apple touch icon (`src/app/apple-icon.tsx`), linked from the document head. */
export const appleIconUrl = () => "/apple-icon";
