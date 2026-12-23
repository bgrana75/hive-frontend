import "server-only";

import { PrismaPg } from "@prisma/adapter-pg";

import { env } from "@/config/env";
import { PrismaClient } from "@/generated/prisma/client";
import { perfTraceEnabled, sqlLabel, tracePerf } from "@/server/perf-trace";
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
  return singleton("db", () => {
    const adapter = new PrismaPg({ connectionString: url });
    if (!perfTraceEnabled()) return new PrismaClient({ adapter });
    // PERF_TRACE: one line per query with its duration (the start is derived from it).
    const client = new PrismaClient({ adapter, log: [{ emit: "event", level: "query" }] });
    client.$on("query", (event) => tracePerf("db", sqlLabel(event.query), Date.now() - event.duration));
    return client as unknown as PrismaClient;
  });
}
