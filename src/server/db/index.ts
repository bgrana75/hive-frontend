import "server-only";

import { PrismaPg } from "@prisma/adapter-pg";

import { env } from "@/config/env";
import { PrismaClient } from "@/generated/prisma/client";
import { singleton } from "@/server/singleton";

/** DATABASE_URL is unset. Thrown by `getDb()`, never at import, so builds run without a `.env`. */
export class DbConfigError extends Error {
  constructor() {
    super("Our database is not configured: set DATABASE_URL (see .env.example).");
    this.name = "DbConfigError";
  }
}

export function isDbConfigured(): boolean {
  return env.DATABASE_URL !== undefined;
}

/**
 * The Prisma gateway: our own PostgreSQL. Returns the one client for this process, created on
 * first use (Prisma connects lazily, on the first query). Throws `DbConfigError` without
 * DATABASE_URL. Only `*.data.ts` files call it.
 */
export function getDb(): PrismaClient {
  const url = env.DATABASE_URL;
  if (url === undefined) throw new DbConfigError();
  return singleton("db", () => new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) }));
}
