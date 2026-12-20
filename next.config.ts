import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

import { HIVE_PATH_REWRITES } from "./src/config/routes";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // CLAUDE.md is the single source of project rules; keep `next dev` from writing AGENTS.md.
  agentRules: false,
  experimental: {
    agentUpgrade: false,
  },
  // User images are resized by the Hive image proxy, never by this server (src/domain/media).
  images: {
    loader: "custom",
    loaderFile: "./src/domain/media/image-loader.ts",
    // Widths the srcset offers: phone widths up to the 724px feed column at 2x.
    deviceSizes: [390, 480, 640, 750, 828, 1080, 1448],
    imageSizes: [64, 128, 256],
  },
  // Hive-style public URLs (/@author/permlink, /@account) → their route folders.
  async rewrites() {
    return [...HIVE_PATH_REWRITES];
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
