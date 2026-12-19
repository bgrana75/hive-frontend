import "server-only";

import { z } from "zod";

/** Public Hive API nodes, tried in this order. Override with HIVE_RPC_NODES. */
export const DEFAULT_HIVE_RPC_NODES = [
  "https://api.hive.blog",
  "https://api.deathwing.me",
  "https://api.openhive.network",
  "https://techcoderx.com",
  "https://hive-api.arcange.eu",
];

/** Comma-separated list of http(s) URLs, at least one. */
const urlList = z
  .string()
  .transform((value) =>
    value
      .split(",")
      .map((url) => url.trim())
      .filter(Boolean),
  )
  .pipe(z.array(z.url({ protocol: /^https?$/ })).min(1));

/**
 * Server environment. Vars that no code uses yet are optional so the app builds without a `.env`;
 * the gateway that needs one reports it when it is missing.
 */
const serverEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),

  DATABASE_URL: z.url().optional(),

  HAFSQL_HOST: z.string().optional(),
  HAFSQL_PORT: z.coerce.number().int().min(1).max(65535).default(5432),
  HAFSQL_DB: z.string().optional(),
  HAFSQL_USER: z.string().optional(),
  HAFSQL_PASSWORD: z.string().optional(),
  HAFSQL_SSL: z.stringbool().default(true),

  HIVE_RPC_NODES: urlList.default(DEFAULT_HIVE_RPC_NODES),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

/** Parses an env source. `VAR=` (empty string) counts as unset. Throws listing every bad variable. */
export function parseServerEnv(source: Record<string, string | undefined>): ServerEnv {
  const defined = Object.fromEntries(
    Object.entries(source).filter(([, value]) => value !== undefined && value !== ""),
  );
  const result = serverEnvSchema.safeParse(defined);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `  ${issue.path.join(".")}: ${issue.message}`)
      .join("\n");
    throw new Error(`Invalid environment variables:\n${problems}`);
  }
  return result.data;
}

export const env = parseServerEnv(process.env);
