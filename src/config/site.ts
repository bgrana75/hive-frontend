/**
 * Public, non-secret site settings. Safe to import from server and client code.
 * The product name lives here and nowhere else; messages reference it as `{siteName}`.
 */
export const SITE = {
  name: "Hive frontend",
  /** The public origin: canonical URLs and share images are absolute against it. */
  url: "https://hivebr.app",
  defaultLocale: "en",
  /**
   * The `app` field this site writes into its on-chain operations (the like op, LIKES_SPEC §2;
   * later json_metadata.app): `name/version`, at most 64 characters.
   */
  hiveApp: "hivebr.app/0.1",
} as const;

export type Locale = typeof SITE.defaultLocale;
