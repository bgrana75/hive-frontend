import "server-only";

import { z } from "zod";

import { brandErrorClass } from "@/lib/branded-error";

import { readThreeSpeakApiKey } from "@/config/threespeak-key";
import { THREESPEAK_ASSET_PATTERN, THREESPEAK_MIN_FREE_DISK_PCT, threeSpeakEmbedUrl } from "@/config/threespeak";

/**
 * The write side of the 3Speak gateway, its embed service (docs/AUTH.md §9 "Video uploads"): the hosts' health, upload
 * tokens, the bridge from an uploaded asset to its Hive post, the thumbnail, and an asset's public
 * status. Only `src/domain/media/*.data.ts` calls it (`boundaries/threespeak`); only it reads the API
 * key (`boundaries/threespeak-key`). Never caches; one attempt per call, with a timeout; every answer
 * is checked with zod. The key and the tokens never appear in an error or a log.
 */

/** How long one call may take. Health checks are short: a slow host is skipped, not waited for. */
export const THREESPEAK_TIMEOUT_MS = 10_000;
const HEALTH_TIMEOUT_MS = 3_000;

export type ThreeSpeakUploadErrorKind =
  /** THREESPEAK_API_KEY is not set. */
  | "not-configured"
  /** 3Speak refused our key or the request (401, 403, 400). Something to fix on our side. */
  | "refused"
  /** The asset does not exist (404). */
  | "not-found"
  /** No answer, a timeout, a server error, or an answer we cannot trust. */
  | "unavailable";

export class ThreeSpeakUploadError extends Error {
  readonly kind: ThreeSpeakUploadErrorKind;
  /** The HTTP status when there was one, for our logs. */
  readonly status: number | null;

  constructor(kind: ThreeSpeakUploadErrorKind, status: number | null = null) {
    super(`3speak: ${kind}${status ? ` (${status})` : ""}`);
    this.name = "ThreeSpeakUploadError";
    this.kind = kind;
    this.status = status;
  }
}
brandErrorClass(ThreeSpeakUploadError, "ThreeSpeakUploadError");

const healthSchema = z.object({
  status: z.string(),
  freeDiskPct: z.number().optional(),
  acceptingUploads: z.boolean().optional(),
});

const tokenSchema = z.object({
  token: z.string().min(1).max(8_192),
  permlink: z.string().regex(THREESPEAK_ASSET_PATTERN),
  embed_url: z.string(),
  expires_at: z.string().optional(),
});

const videoSchema = z.object({
  owner: z.string(),
  permlink: z.string(),
  status: z.string(),
  short: z.boolean().optional(),
  hive_permlink: z.string().nullable().optional(),
  encodingProgress: z.number().nullable().optional(),
});

export type ThreeSpeakVideo = z.infer<typeof videoSchema>;

export interface UploadTokenRequest {
  /** The Hive account the upload is attributed to: ALWAYS the session's account (3Speak trusts it). */
  owner: string;
  frontendApp: string;
  short: boolean;
  /** Our site's origin: the browser's Origin must match it exactly. */
  allowedOrigin: string;
  maxFileSize: number;
  ttlSeconds: number;
}

export interface UploadToken {
  /** A single-use credential for one upload. The browser gets it; logs never do. */
  token: string;
  /** The asset permlink bound to the token (NOT the Hive post's permlink). */
  asset: string;
  embedUrl: string;
}

export interface HiveLink {
  hiveAuthor: string;
  hivePermlink: string;
  hiveTitle: string;
  hiveBody: string;
  hiveTags: string[];
}

function apiKey(): string {
  const key = readThreeSpeakApiKey();
  if (key === null) throw new ThreeSpeakUploadError("not-configured");
  return key;
}

/** Whether the API key is set (nothing else is checked: no call is made). */
export function isThreeSpeakConfigured(): boolean {
  return readThreeSpeakApiKey() !== null;
}

async function call(url: URL, init: RequestInit, timeoutMs = THREESPEAK_TIMEOUT_MS): Promise<{ status: number; body: unknown }> {
  let response: Response;
  try {
    response = await fetch(url, { ...init, cache: "no-store", signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    throw new ThreeSpeakUploadError("unavailable");
  }
  const body: unknown = await response.json().catch(() => null);
  if (response.ok) return { status: response.status, body };
  if (response.status === 404) throw new ThreeSpeakUploadError("not-found", 404);
  if (response.status >= 500 || response.status === 429) throw new ThreeSpeakUploadError("unavailable", response.status);
  throw new ThreeSpeakUploadError("refused", response.status);
}

const keyed = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "X-API-Key": apiKey(), "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

const assetUrl = (host: string, asset: string, suffix = "") => {
  if (!THREESPEAK_ASSET_PATTERN.test(asset)) throw new ThreeSpeakUploadError("refused");
  return new URL(`/video/${asset}${suffix}`, host);
};

/** The first host, in the given order, that is up, accepts uploads and has disk to spare; null when none does. */
export async function pickUploadHost(hosts: readonly string[]): Promise<string | null> {
  for (const host of hosts) {
    try {
      const { body } = await call(new URL("/health", host), { method: "GET" }, HEALTH_TIMEOUT_MS);
      const health = healthSchema.safeParse(body);
      if (!health.success || health.data.status !== "ok" || health.data.acceptingUploads === false) continue;
      if ((health.data.freeDiskPct ?? 100) < THREESPEAK_MIN_FREE_DISK_PCT) continue;
      return host;
    } catch {
      // A host that does not answer is skipped.
    }
  }
  return null;
}

/**
 * Mints a single-use upload token on `host` for `request.owner`. The answer's embed URL must be the
 * canonical one for that owner and the asset it names; anything else counts as unreadable.
 */
export async function mintUploadToken(host: string, request: UploadTokenRequest): Promise<UploadToken> {
  const { body } = await call(
    new URL("/uploads/token", host),
    keyed({
      owner: request.owner,
      frontend_app: request.frontendApp,
      short: request.short,
      allowed_origins: [request.allowedOrigin],
      max_file_size: request.maxFileSize,
      ttl: request.ttlSeconds,
    }),
  );
  const parsed = tokenSchema.safeParse(body);
  if (!parsed.success) throw new ThreeSpeakUploadError("unavailable");
  const embedUrl = threeSpeakEmbedUrl(request.owner, parsed.data.permlink);
  if (parsed.data.embed_url !== embedUrl) throw new ThreeSpeakUploadError("unavailable");
  return { token: parsed.data.token, asset: parsed.data.permlink, embedUrl };
}

/** The bridge (mandatory): binds the asset to its Hive post, so it can appear in 3Speak's feeds. */
export async function linkVideoToHive(host: string, asset: string, link: HiveLink): Promise<void> {
  await call(
    assetUrl(host, asset, "/hive"),
    keyed({ hive_author: link.hiveAuthor, hive_permlink: link.hivePermlink, hive_title: link.hiveTitle, hive_body: link.hiveBody, hive_tags: link.hiveTags }),
  );
}

/** Sets the asset's thumbnail (non-fatal for the caller). */
export async function setVideoThumbnail(host: string, asset: string, thumbnailUrl: string): Promise<void> {
  await call(assetUrl(host, asset, "/thumbnail"), keyed({ thumbnail_url: thumbnailUrl }));
}

/** An asset's public document (no key), or null when 3Speak does not know it. */
export async function readVideo(host: string, asset: string): Promise<ThreeSpeakVideo | null> {
  try {
    const { body } = await call(assetUrl(host, asset), { method: "GET" });
    const parsed = videoSchema.safeParse(body);
    if (!parsed.success) throw new ThreeSpeakUploadError("unavailable");
    return parsed.data;
  } catch (error) {
    if (error instanceof ThreeSpeakUploadError && error.kind === "not-found") return null;
    throw error;
  }
}
