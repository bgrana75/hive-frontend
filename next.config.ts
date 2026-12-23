import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

import { PATH_REWRITES } from "./src/config/routes";

const nextConfig: NextConfig = {
  cacheComponents: true,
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
