import "server-only";

import { z } from "zod";

import { PUBLIC_HIVE_NODES } from "./hive-nodes";

/** The server's Hive API nodes by default: the public list (src/config/hive-nodes.ts). Override with HIVE_RPC_NODES. */
export const DEFAULT_HIVE_RPC_NODES: string[] = [...PUBLIC_HIVE_NODES];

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

  /**
   * Reads that have a Hive API fallback skip HafSQL and use the fallback straight away
   * (src/server/hafsql/fallback.ts). For trying the fallback in local development; never on in production.
   */
  HAFSQL_FORCE_FALLBACK: z.stringbool().default(false),

  /**
   * Request-time HafSQL only for signed-in readers (a session cookie): anonymous visitors and crawlers
   * are served from our mirror and the Hive API, never from the shared HafSQL node (owner,
   * 2027-01-01: "a free service, we need to respect it"). Off only to compare (docs/HAFSQL_NOTES.md §16 "Sharing HafSQL").
   */
  HAFSQL_SIGNED_IN_ONLY: z.stringbool().default(true),
  /** Request-time HafSQL queries per second the web process starts at most; beyond, refused as busy (the Hive API answers). */
  HAFSQL_MAX_QUERIES_PER_SECOND: z.coerce.number().positive().default(4),
  /**
   * The reader's browser reads the chain (docs/HAFSQL_NOTES.md §20): an anonymous reader's post or snap
   * page that our mirror does not hold is a light shell, and the browser reads it from public Hive API
   * nodes; the server makes no chain read for it. Verified search engines and signed-in readers are
   * served by the server as before. Off: every page as before.
   */
  BROWSER_CHAIN_READS: z.stringbool().default(true),
  /**
   * Hive API calls per second across all nodes (the 8 default nodes × 4), and per node; calls running at once per
   * node; the anonymous shares inside the global budget (all anonymous calls, and anonymous page reads alone: the rest
   * of the anonymous share is the proxy's existence checks', the rest of the global one signed-in readers').
   * Beyond: refused at once, and that read degrades.
   */
  HIVE_RPC_MAX_CALLS_PER_SECOND: z.coerce.number().positive().default(32),
  HIVE_RPC_NODE_MAX_CALLS_PER_SECOND: z.coerce.number().positive().default(4),
  HIVE_RPC_NODE_MAX_CONCURRENT: z.coerce.number().int().positive().default(4),
  HIVE_RPC_ANONYMOUS_MAX_CALLS_PER_SECOND: z.coerce.number().positive().default(24),
  HIVE_RPC_ANONYMOUS_PAGE_MAX_CALLS_PER_SECOND: z.coerce.number().positive().default(16),
  /** Verified search engines' page reads (docs/SEO.md "Who gets what"): their own share of the budget. */
  HIVE_RPC_CRAWLER_MAX_CALLS_PER_SECOND: z.coerce.number().positive().default(4),

  /**
   * Admission control (src/server/admission.ts): page renders the web process runs at once, and
   * requests that may wait for a slot; beyond both, 503 with Retry-After. Signed-in readers and
   * /api/health are never refused. About 8 MB of heap per render in progress (docs/HAFSQL_NOTES.md §16 "Overload").
   */
  RENDER_MAX_IN_FLIGHT: z.coerce.number().int().min(1).default(16),
  RENDER_MAX_QUEUED: z.coerce.number().int().min(0).default(32),

  /**
   * Logs one `perf` line per gateway read (HafSQL connect and query, our DB query, Hive API call,
   * each fallback read) with its start time and duration, so a cold page load can be attributed
   * per read (`scripts/perf-cold-load.mjs`, docs/HAFSQL_NOTES.md §17). Off by default; never on in production.
   */
  PERF_TRACE: z.stringbool().default(false),

  /**
   * The ingest job reads the chain from Hive API nodes (block_api + bridge) instead of HafSQL on
   * every pass, as it does on its own when HafSQL is down or far behind (docs/INGEST.md §9). For
   * trying the ingest fallback locally, against a throwaway database; never on in production.
   */
  INGEST_FORCE_FALLBACK: z.stringbool().default(false),

  /**
   * Google sign-in (docs/AUTH.md §9), an OAuth client of type "Web application". Both or neither:
   * without them the Google button is not offered and everything else works.
   */
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),

  /**
   * The kill switch for server-side signing (docs/AUTH.md §4). Off unless set to true: with it off,
   * the server signs nothing and every user signs in their own wallet. The app account's posting
   * key is NOT part of this schema; only src/server/signer reads it (src/config/signer-key.ts).
   */
  SERVER_SIGNING_ENABLED: z.stringbool().default(false),

  /**
   * Image uploads, signed by the app account (docs/AUTH.md §9 "Image uploads"). Off unless set to
   * true, and only while SERVER_SIGNING_ENABLED is on too: turns uploads off on their own.
   */
  IMAGE_UPLOAD_ENABLED: z.stringbool().default(false),
  /**
   * Video uploads to 3Speak (docs/AUTH.md §9 "Video uploads"). Off unless set to true: with it off
   * no upload token is minted, the Video tool is not offered and the server signs no post carrying
   * a 3Speak upload. Needs THREESPEAK_API_KEY, which is NOT part of this schema (only
   * src/server/threespeak reads it, src/config/threespeak-key.ts).
   */
  VIDEO_UPLOAD_ENABLED: z.stringbool().default(false),
  /**
   * Account creation for Google users without a Hive account (docs/AUTH.md §10): the app account
   * creates it with `create_claimed_account`, signed with its ACTIVE key. Off unless set to true;
   * with it off nobody can request an account and the queue is not processed. The active key and
   * the custody secrets are NOT part of this schema (src/config/creator-key.ts, custody-key.ts).
   */
  ACCOUNT_CREATION_ENABLED: z.stringbool().default(false),
  /**
   * How many requests may wait in the creation queue at once (waiting + creating). 1 by default,
   * for the first real runs; raise it once creation is proven.
   */
  ACCOUNT_CREATION_QUEUE_LIMIT: z.coerce.number().int().min(0).max(10_000).default(1),
  /** Account creation tokens the app account claims per day: only the expected wait shown in the queue uses it. */
  ACCOUNT_CREATION_TOKENS_PER_DAY: z.coerce.number().positive().max(1_000).default(1),

  /** The Hive image hoster that stores uploads (openhive-network/imagehoster). */
  IMAGE_HOSTER_URL: z.url().default("https://images.hive.blog"),

  /**
   * The service worker's kill switch (docs/PWA.md §3). On by default: production pages register
   * `/sw.js`. Set to false to recall a bad worker: `/sw.js` then serves a worker that clears its
   * caches and unregisters itself on every device that checks for an update, and pages built with
   * the flag off stop registering it.
   */
  SERVICE_WORKER_ENABLED: z.stringbool().default(true),

  /**
   * Search engine indexing (docs/SEO.md), THE launch switch. Off by default: every page answers
   * `X-Robots-Tag: noindex, nofollow` and robots.txt advertises no sitemap. On: the header goes,
   * pages follow their own metadata (per-user and thin pages stay noindex), and robots.txt lists
   * the sitemap index and the paths not to crawl. Read once at startup: a restart applies it.
   */
  SEARCH_INDEXING_ENABLED: z.stringbool().default(false),
  /**
   * The Content-Security-Policy on every page (src/domain/security/content-security-policy.ts): `off`,
   * `report-only` (violations are reported to /api/csp-report and counted, nothing is blocked) or
   * `enforce`. Default report-only until a clean day of reports; then `CSP_MODE=enforce`.
   */
  CSP_MODE: z.enum(["off", "report-only", "enforce"]).default("report-only"),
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

/** Google sign-in is offered only when both its client id and secret are set. */
export const isGoogleConfigured = () => Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
