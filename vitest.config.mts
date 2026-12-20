import { existsSync } from "node:fs";

import { defineConfig } from "vitest/config";

/**
 * `pnpm test` runs unit tests only and never needs the network.
 * `pnpm test:integration` (INTEGRATION=1) runs `*.integration.test.ts` instead, against the
 * services configured in `.env`. Vitest does not load `.env` into process.env, so it is loaded here.
 */
const integration = process.env.INTEGRATION === "1";
if (integration && existsSync(".env")) process.loadEnvFile(".env");

/**
 * Tests run in node. Component tests (`*.test.tsx`) opt into jsdom with a
 * `// @vitest-environment jsdom` first line and render through `renderWithIntl` (src/test/render.tsx).
 */
export default defineConfig({
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    environment: "node",
    include: integration
      ? ["src/**/*.integration.test.ts"]
      : ["src/**/*.test.ts", "src/**/*.test.tsx"],
    exclude: integration ? [] : ["src/**/*.integration.test.ts"],
    setupFiles: ["./vitest.setup.ts"],
    testTimeout: integration ? 30_000 : undefined,
  },
});
