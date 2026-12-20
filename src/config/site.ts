/**
 * Public, non-secret site settings. Safe to import from server and client code.
 * The product name lives here and nowhere else; messages reference it as `{siteName}`.
 */
export const SITE = {
  name: "Hive frontend",
  /** The public origin: canonical URLs and share images are absolute against it. */
  url: "https://hivebr.app",
  defaultLocale: "en",
} as const;

export type Locale = typeof SITE.defaultLocale;
