import "server-only";

import { z } from "zod";

import { THREESPEAK_READ_TIMEOUT_MS, THREESPEAK_READ_URL, THREESPEAK_USER_AGENT } from "@/config/threespeak";
import { brandErrorClass } from "@/lib/branded-error";
import { createCircuitBreaker, type CircuitBreaker } from "@/server/circuit-breaker";
import { tracePerf } from "@/server/perf-trace";
import { singleton } from "@/server/singleton";

/**
 * The gateway to 3Speak's public read API (`THREESPEAK_READ_URL`, checker.3speak.tv): GET only, no
 * key. Server-side only, never from the browser. Answers are checked with zod; an item that does
 * not parse is dropped, not the page. One attempt per call, with a timeout, behind a circuit breaker
 * (two failures in a row: no call for a minute), so an outage costs readers nothing but a quick
 * "unavailable". Never caches (the DAL does, src/domain/video/short.data.ts), never sends anything
 * about a reader (no `currentuser`, no cookies; a generic User-Agent), never asks for NSFW (`nsfw=false`).
 */

export type ThreeSpeakErrorKind = "timeout" | "unavailable" | "invalid" | "circuit-open";

export class ThreeSpeakError extends Error {
  readonly kind: ThreeSpeakErrorKind;
  constructor(kind: ThreeSpeakErrorKind, detail?: string) {
    super(`3speak: ${kind}${detail ? ` (${detail})` : ""}`);
    this.name = "ThreeSpeakError";
    this.kind = kind;
  }
}
brandErrorClass(ThreeSpeakError, "ThreeSpeakError");

/** Longest page the API serves (`limit` is clamped to 1–100 there). */
export const THREESPEAK_MAX_LIMIT = 100;

/**
 * One short as the read API lists it (`/shortssorted`, `/shorts/{username}`), the fields we use.
 * `owner` / `permlink` name the video ASSET (the player's `?v=owner/permlink`); the Hive post is
 * `embed_url`, `@author/hivePermlink` (null until 3Speak linked them). See src/domain/video/short.ts.
 */
const itemSchema = z.object({
  owner: z.string().min(1).max(32),
  permlink: z.string().min(1).max(256),
  embed_url: z.string().max(300).nullish(),
  createdAt: z.iso.datetime({ offset: true }),
  thumbnail_url: z.string().max(1_000).nullish(),
  hive_tags: z.array(z.string().max(100)).max(50).nullish(),
  frontend_app: z.string().max(64).nullish(),
});

/** A short as the gateway returns it: plain, validated, nothing interpreted yet. */
export interface ThreeSpeakShort {
  owner: string;
  permlink: string;
  /** `@author/hivePermlink`, or null when the asset has no Hive post yet. */
  embedUrl: string | null;
  createdAt: Date;
  thumbnailUrl: string | null;
  tags: string[];
  app: string | null;
}

const pageSchema = z.object({
  success: z.literal(true),
  page: z.number().int().positive(),
  totalPages: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
  shorts: z.array(z.unknown()).max(THREESPEAK_MAX_LIMIT),
});

export interface ThreeSpeakShortsPage {
  page: number;
  totalPages: number;
  total: number;
  shorts: ThreeSpeakShort[];
  /** Items left out because they did not parse. */
  dropped: number;
}

/** Parses one page of the read API. Throws ThreeSpeakError("invalid") when the page itself is not one. Exported for tests. */
export function parseShortsPage(body: unknown): ThreeSpeakShortsPage {
  const page = pageSchema.safeParse(body);
  if (!page.success) throw new ThreeSpeakError("invalid", "page shape");
  const shorts: ThreeSpeakShort[] = [];
  for (const raw of page.data.shorts) {
    const item = itemSchema.safeParse(raw);
    if (!item.success) continue;
    const { owner, permlink, embed_url, createdAt, thumbnail_url, hive_tags, frontend_app } = item.data;
    shorts.push({
      owner,
      permlink,
      embedUrl: embed_url ?? null,
      createdAt: new Date(createdAt),
      thumbnailUrl: thumbnail_url ?? null,
      tags: hive_tags ?? [],
      app: frontend_app ?? null,
    });
  }
  return { page: page.data.page, totalPages: page.data.totalPages, total: page.data.total, shorts, dropped: page.data.shorts.length - shorts.length };
}

export interface ThreeSpeakClientOptions {
  baseUrl?: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
  breaker?: CircuitBreaker;
}

export interface ThreeSpeakClient {
  /** The newest shorts, newest first (`/shortssorted?chrono=1`: no 3Speak ranking, which is reward-weighted). */
  latestShorts(page: number, limit: number): Promise<ThreeSpeakShortsPage>;
  /** One account's shorts, newest first (`/shorts/{username}`): for a profile. */
  userShorts(username: string, page: number, limit: number): Promise<ThreeSpeakShortsPage>;
}

const clampLimit = (limit: number) => Math.min(THREESPEAK_MAX_LIMIT, Math.max(1, Math.trunc(limit)));
const clampPage = (page: number) => Math.max(1, Math.trunc(page));

export function createThreeSpeakClient({
  baseUrl = THREESPEAK_READ_URL,
  timeoutMs = THREESPEAK_READ_TIMEOUT_MS,
  fetch: fetchImpl = fetch,
  breaker = createCircuitBreaker({ failureThreshold: 2, cooldownMs: 60_000 }),
}: ThreeSpeakClientOptions = {}): ThreeSpeakClient {
  async function read(path: string, params: Record<string, string>, label: string): Promise<ThreeSpeakShortsPage> {
    if (!breaker.canRequest()) throw new ThreeSpeakError("circuit-open");
    const url = new URL(path, baseUrl);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    const started = Date.now();
    let response: Response;
    try {
      response = await fetchImpl(url, {
        headers: { accept: "application/json", "user-agent": THREESPEAK_USER_AGENT },
        credentials: "omit",
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      breaker.recordFailure();
      const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
      throw new ThreeSpeakError(timedOut ? "timeout" : "unavailable");
    } finally {
      tracePerf("read", `3speak ${label}`, started);
    }
    if (!response.ok) {
      breaker.recordFailure();
      throw new ThreeSpeakError("unavailable", `status ${response.status}`);
    }
    const body: unknown = await response.json().catch(() => null);
    try {
      const page = parseShortsPage(body);
      breaker.recordSuccess();
      return page;
    } catch (error) {
      breaker.recordFailure();
      throw error;
    }
  }

  return {
    latestShorts: (page, limit) =>
      read("/shortssorted", { chrono: "1", nsfw: "false", page: String(clampPage(page)), limit: String(clampLimit(limit)) }, "latest shorts"),
    userShorts: (username, page, limit) =>
      read(`/shorts/${encodeURIComponent(username)}`, { nsfw: "false", page: String(clampPage(page)), limit: String(clampLimit(limit)) }, "user shorts"),
  };
}

/** The process's one client (its breaker is shared by every request). */
export const threeSpeak = (): ThreeSpeakClient => singleton("threespeak", () => createThreeSpeakClient());
