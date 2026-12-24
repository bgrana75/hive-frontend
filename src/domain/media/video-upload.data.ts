import "server-only";

import { env } from "@/config/env";
import { THREESPEAK_APP, THREESPEAK_UPLOAD_HOSTS, VIDEO_UPLOAD_LIMITS, VIDEO_UPLOAD_TOKEN_TTL_SECONDS } from "@/config/threespeak";
import { readBridgePost } from "@/domain/content/bridge.data";
import { emptyQueryStats, type StreamResult } from "@/domain/ingest/ingest";
import type { RateLimitBucket } from "@/domain/rate-limit/rate-limit";
import { hitRateLimit } from "@/domain/rate-limit/rate-limit.data";
import { getDb, isDbConfigured } from "@/server/db";
import { createLogger } from "@/server/logger";
import {
  isThreeSpeakConfigured,
  linkVideoToHive,
  mintUploadToken,
  pickUploadHost,
  readVideo,
  setVideoThumbnail,
  ThreeSpeakUploadError,
} from "@/server/threespeak";

import {
  ABANDON_TOKEN_AFTER_MS,
  ABANDON_UPLOAD_AFTER_MS,
  bridgeRetryDelayMs,
  bridgeTagsOf,
  isVideoAsset,
  MAX_BRIDGE_ATTEMPTS,
  ownVideoOf,
  type VideoUploadError,
  type VideoUploadMode,
  type VideoUploadState,
} from "./video-upload";

/**
 * Video uploads to 3Speak, our side (docs/AUTH.md §9 "Video uploads"). The API key authenticates OUR
 * app and 3Speak trusts the `owner` we name, so the owner is always the session's account, passed in
 * by the Server Action, never taken from input. Every token we mint is a `video_upload` row: the
 * record the signer's reward-split rule checks, the audit trail, and the bridge's queue.
 *
 * The ingest job imports this file (`linkPublishedVideos`), so it must never import session.data.ts.
 * Logs carry states, asset names and stable codes: never the token or the key.
 */

const log = createLogger("video-upload");

const ACCOUNT_LIMITS: readonly RateLimitBucket[] = ["videoTokenHour", "videoTokenDay"];
const GLOBAL_LIMITS: readonly RateLimitBucket[] = ["videoTokenGlobalMinute", "videoTokenGlobalDay"];
/** Due bridge calls handled per job run (each is a Hive API read and one or two 3Speak calls). */
const BRIDGE_BATCH = 10;

export type VideoResult<T> = { ok: true; value: T } | { ok: false; error: VideoUploadError };

/** What the browser needs to send the bytes: a single-use token, the host it is good on, and the asset it names. */
export interface IssuedVideoUpload {
  token: string;
  host: string;
  asset: string;
  embedUrl: string;
  mode: VideoUploadMode;
  maxBytes: number;
}

/** Whether uploads can be offered: the switch is on and the key is set (no call is made). */
export function isVideoUploadOffered(): boolean {
  return env.VIDEO_UPLOAD_ENABLED && isThreeSpeakConfigured();
}

/**
 * Mints an upload token for `account` (the session's) and records it. `origin` is our site's origin
 * (the browser's Origin must match it at 3Speak). Refused when uploads are off, over the limits, or
 * when no upload host answers. Throws only when the database is unreachable.
 */
export async function issueVideoUpload(account: string, mode: VideoUploadMode, origin: string): Promise<VideoResult<IssuedVideoUpload>> {
  if (!isVideoUploadOffered()) return { ok: false, error: "upload-off" };
  for (const bucket of ACCOUNT_LIMITS) {
    if (!(await hitRateLimit(bucket, `account:${account}`)).allowed) return { ok: false, error: "rate-limited" };
  }
  for (const bucket of GLOBAL_LIMITS) {
    if (!(await hitRateLimit(bucket, "all")).allowed) return { ok: false, error: "rate-limited" };
  }
  const host = await pickUploadHost(THREESPEAK_UPLOAD_HOSTS);
  if (host === null) return { ok: false, error: "unavailable" };
  const { maxBytes } = VIDEO_UPLOAD_LIMITS[mode];
  try {
    const minted = await mintUploadToken(host, {
      owner: account,
      frontendApp: THREESPEAK_APP,
      short: mode === "short",
      allowedOrigin: origin,
      maxFileSize: maxBytes,
      ttlSeconds: VIDEO_UPLOAD_TOKEN_TTL_SECONDS,
    });
    await getDb().videoUpload.create({
      data: { account, asset: minted.asset, host, embedUrl: minted.embedUrl, short: mode === "short", state: "token-issued" satisfies VideoUploadState },
    });
    return { ok: true, value: { token: minted.token, host, asset: minted.asset, embedUrl: minted.embedUrl, mode, maxBytes } };
  } catch (error) {
    if (!(error instanceof ThreeSpeakUploadError)) throw error;
    // A refusal of our key or request is ours to fix; the user sees "could not upload".
    if (error.kind === "refused" || error.kind === "not-configured") log.error(`token refused by 3Speak: ${error.message}`);
    return { ok: false, error: "unavailable" };
  }
}

const own = (account: string, asset: string) => ({ account, asset });

/**
 * The browser says the bytes of `account`'s upload `asset` are at 3Speak: checked with 3Speak's public
 * status (the asset must exist and be `account`'s); when 3Speak cannot be asked, our own record of the
 * token is trusted (the post shows 3Speak's placeholder until it encodes). Idempotent.
 */
export async function confirmVideoUploaded(account: string, asset: string): Promise<VideoResult<null>> {
  if (!isVideoAsset(asset)) return { ok: false, error: "failed" };
  const row = await getDb().videoUpload.findFirst({ where: own(account, asset) });
  if (!row || (row.state !== "token-issued" && row.state !== "uploaded")) return { ok: false, error: "failed" };
  if (row.state === "uploaded") return { ok: true, value: null };
  try {
    const video = await readVideo(row.host, asset);
    if (video === null || video.owner !== account) return { ok: false, error: "failed" };
  } catch {
    log.info(`3Speak status unavailable for ${asset}; trusting our token record`);
  }
  await getDb().videoUpload.updateMany({
    where: { ...own(account, asset), state: "token-issued" },
    data: { state: "uploaded" satisfies VideoUploadState, uploadedAt: new Date() },
  });
  return { ok: true, value: null };
}

/** `account` cancelled or removed the upload before publishing: the record says so (the bytes stay unlisted at 3Speak). */
export async function abandonVideoUpload(account: string, asset: string): Promise<void> {
  if (!isVideoAsset(asset)) return;
  await getDb().videoUpload.updateMany({
    where: { ...own(account, asset), state: { in: ["token-issued", "uploaded"] } },
    data: { state: "failed" satisfies VideoUploadState, failureReason: "cancelled" },
  });
}

/**
 * Whether the server may sign a new post of kind `mode` carrying `asset` for `account` with its
 * reward split: uploads are on, our server issued the token for this asset to this account for this
 * kind of post, the bytes are uploaded, and it is not published yet (one asset, one post).
 */
export async function isPublishableVideo(account: string, asset: string, mode: VideoUploadMode): Promise<boolean> {
  if (!env.VIDEO_UPLOAD_ENABLED || !isVideoAsset(asset)) return false;
  const row = await getDb().videoUpload.findFirst({ where: { ...own(account, asset), short: mode === "short", state: "uploaded" }, select: { id: true } });
  return row !== null;
}

/**
 * A post or snap carrying `account`'s upload `asset` left for the chain as `hivePermlink` (either
 * signing route's after-broadcast effect): the bridge call is due now. The browser's word on the
 * wallet route only queues the call: the job checks the post on chain before calling 3Speak.
 */
export async function recordVideoPublished(account: string, asset: string, hivePermlink: string, mode: VideoUploadMode): Promise<void> {
  const now = new Date();
  await getDb().videoUpload.updateMany({
    where: { ...own(account, asset), short: mode === "short", state: { in: ["token-issued", "uploaded"] } },
    data: { state: "published-on-hive" satisfies VideoUploadState, hivePermlink, publishedAt: now, attempts: 0, nextAttemptAt: now },
  });
}

type DueRow = { id: bigint; account: string; asset: string; host: string; hivePermlink: string | null; attempts: number };

/** What one bridge attempt came to. */
type BridgeOutcome = "linked" | "retry" | "failed";

async function bridgeOne(row: DueRow): Promise<BridgeOutcome> {
  if (row.hivePermlink === null) return "failed";
  const post = await readBridgePost(row.account, row.hivePermlink);
  // Not on chain (or not in hivemind) yet: try again later.
  if (post === null) return "retry";
  if (ownVideoOf(post.json_metadata, row.account)?.asset !== row.asset) return "failed";
  await linkVideoToHive(row.host, row.asset, {
    hiveAuthor: row.account,
    hivePermlink: row.hivePermlink,
    hiveTitle: post.title,
    hiveBody: post.body,
    hiveTags: bridgeTagsOf(post.json_metadata),
  });
  const thumbnail = ownVideoOf(post.json_metadata, row.account)?.thumbnail;
  if (thumbnail) await setVideoThumbnail(row.host, row.asset, thumbnail).catch((error: unknown) => log.info(`thumbnail for ${row.asset} not set: ${error instanceof Error ? error.message : "unknown"}`));
  return "linked";
}

/**
 * The bridge step of the ingest timer (stream `video-bridge`): for each due `published-on-hive` row,
 * checks that the post is on chain and carries this asset, then binds it at 3Speak (`POST
 * /video/{asset}/hive`, mandatory, then the thumbnail). Retried with a growing delay until it lands
 * or MAX_BRIDGE_ATTEMPTS. Also gives up uploads that were never finished or never published. Needs
 * only the API key (pending bridges complete even after the upload switch is turned off).
 */
export async function linkPublishedVideos(now = new Date()): Promise<StreamResult> {
  const result: StreamResult = { stream: "video-bridge", read: 0, written: 0, hafsql: emptyQueryStats() };
  if (!isDbConfigured()) return { ...result, skipped: "no database" };
  if (!isThreeSpeakConfigured()) return { ...result, skipped: "THREESPEAK_API_KEY is not set" };
  const db = getDb();
  const abandoned = await db.videoUpload.updateMany({
    where: {
      OR: [
        { state: "token-issued", createdAt: { lt: new Date(now.getTime() - ABANDON_TOKEN_AFTER_MS) } },
        { state: "uploaded", createdAt: { lt: new Date(now.getTime() - ABANDON_UPLOAD_AFTER_MS) } },
      ],
    },
    data: { state: "failed" satisfies VideoUploadState, failureReason: "abandoned" },
  });
  const due = await db.videoUpload.findMany({
    where: { state: "published-on-hive", nextAttemptAt: { lte: now } },
    orderBy: { nextAttemptAt: "asc" },
    take: BRIDGE_BATCH,
    select: { id: true, account: true, asset: true, host: true, hivePermlink: true, attempts: true },
  });
  const details = { linked: 0, retried: 0, failed: 0, abandoned: abandoned.count };
  for (const row of due) {
    result.read += 1;
    let outcome: BridgeOutcome;
    try {
      outcome = await bridgeOne(row);
    } catch (error) {
      if (error instanceof ThreeSpeakUploadError && error.kind === "refused") log.error(`bridge refused for ${row.asset}: ${error.message}`);
      outcome = "retry";
    }
    const attempts = row.attempts + 1;
    if (outcome === "retry" && attempts >= MAX_BRIDGE_ATTEMPTS) outcome = "failed";
    const data =
      outcome === "linked"
        ? { state: "linked" satisfies VideoUploadState, linkedAt: now, attempts, nextAttemptAt: null }
        : outcome === "failed"
          ? { state: "failed" satisfies VideoUploadState, failureReason: attempts >= MAX_BRIDGE_ATTEMPTS ? "bridge-gave-up" : "post-mismatch", attempts, nextAttemptAt: null }
          : { attempts, nextAttemptAt: new Date(now.getTime() + bridgeRetryDelayMs(attempts)) };
    await db.videoUpload.updateMany({ where: { id: row.id, state: "published-on-hive" }, data });
    result.written += 1;
    details[outcome === "linked" ? "linked" : outcome === "failed" ? "failed" : "retried"] += 1;
    if (outcome === "failed") log.error(`bridge for ${row.asset} gave up: ${data.state === "failed" ? data.failureReason : ""}`);
  }
  return { ...result, details };
}
