import { readFileSync } from "node:fs";

import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

import { themeTokensOf } from "./src/components/theme/theme-tokens";
import { PATH_REWRITES } from "./src/config/routes";

const nextConfig: NextConfig = {
  cacheComponents: true,
  // The theme colours the manifest, icons, theme-color and offline page need, read from the one
  // stylesheet at build time (src/components/theme/theme-tokens.ts → src/config/theme-colours.ts).
  env: {
    THEME_COLOURS: JSON.stringify(themeTokensOf(readFileSync("src/app/globals.css", "utf8"))),
  },
  partialPrefetching: true,
  // CLAUDE.md is the single source of project rules; keep `next dev` from writing AGENTS.md.
  agentRules: false,
  experimental: {
    agentUpgrade: false,
    // The root layout is the dynamic `[locale]` segment, so unknown URLs get src/app/global-not-found.tsx.
    globalNotFound: true,
  },
  // User images are resized by the Hive image proxy, never by this server (src/domain/media).
  images: {
    loader: "custom",
    loaderFile: "./src/domain/media/image-loader.ts",
    // Widths the srcset offers: phone widths up to the 724px feed column at 2x.
    deviceSizes: [390, 480, 640, 750, 828, 1080, 1448],
    imageSizes: [64, 128, 256],
  },
  // Every page lives under the locale segment; Hive-style public URLs (/@author/permlink, /@account)
  // → their route folders, and unprefixed paths → English (src/config/routes.ts, docs/I18N.md §2).
  async rewrites() {
    return [...PATH_REWRITES];
  },
  turbopack: {
    // sanitize-html imports postcss only to parse `style` attributes, which the content renderer never
    // allows (`parseStyleAttributes: false`): in the browser it gets a stub instead of ~100 KB.
    resolveAlias: {
      postcss: { browser: "./src/lib/postcss-browser-stub.ts" },
    },
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

export default withNextIntl(nextConfig);
