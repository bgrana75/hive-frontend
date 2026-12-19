import { existsSync } from "node:fs";

import { defineConfig } from "prisma/config";

// The Prisma CLI does not read .env itself (Prisma 7). The app reads DATABASE_URL through
// src/config/env.ts; this file is the CLI's only entry point, outside src, so it loads .env here.
if (existsSync(".env")) process.loadEnvFile(".env");

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  // Empty counts as unset, as in src/config/env.ts.
  datasource: { url: process.env.DATABASE_URL || undefined },
});
