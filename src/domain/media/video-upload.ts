import { z } from "zod";

import {
  THREESPEAK_ASSET_PATTERN,
  THREESPEAK_BENEFICIARIES,
  threeSpeakEmbedUrl,
  VIDEO_UPLOAD_LIMITS,
} from "@/config/threespeak";
import type { CommentOperation, CommentOptionsOperation, PostingOperation } from "@/lib/hive-operations";

/**
 * Video uploads to 3Speak (docs/AUTH.md §9 "Video uploads"): the rules both sides share. Pure; the
 * server side is `video-upload.data.ts` (tokens, the record, the bridge), the browser side
 * `video-upload-client.ts` (the chunked transport) and `use-video-upload.ts` in src/components/content.
 *
 * A Short is a snap (no title, ≤ 120 s, portrait); a long video is a root post. Either way the post's
 * body leads with the player's URL on its own line, its `json_metadata` carries the `video` block
 * other front-ends read, and the new post carries the mandatory reward split (`threeSpeakCommentOptions`).
 * The browser only ever names the asset: the embed URL is written from the session's account and the
 * asset (`threeSpeakEmbedUrl`), and the server signs only for an asset it issued a token for to that
 * account (signing.data.ts).
 */

export type VideoUploadMode = keyof typeof VIDEO_UPLOAD_LIMITS;

export const isVideoAsset = (value: string) => THREESPEAK_ASSET_PATTERN.test(value);

/** Longest thumbnail URL kept (the signer's metadata item limit). */
const MAX_THUMBNAIL_LENGTH = 1_000;
/** The longest duration we write (a day, in seconds): anything longer is a broken reading. */
const MAX_DURATION_SECONDS = 86_400;
/**
 * Bytes a description must leave for the line the builder puts in front (the embed URL and a blank
 * line, ~70 bytes), so the whole body stays within the comment limit.
 */
export const VIDEO_BODY_ALLOWANCE = 300;

/**
 * The video a post or snap carries, as an action input: the asset (3Speak's permlink, bound to the
 * token our server minted for the session's account), the chosen thumbnail (an https URL, normally
 * from our own image upload) and the duration in whole seconds when the browser could read it.
 */
export const videoInputSchema = z.object({
  asset: z.string().refine(isVideoAsset),
  thumbnail: z
    .url({ protocol: /^https$/ })
    .max(MAX_THUMBNAIL_LENGTH)
    .nullable(),
  duration: z.number().int().min(0).max(MAX_DURATION_SECONDS).nullable(),
});
export type VideoInput = z.infer<typeof videoInputSchema>;

/** The `video` block of `json_metadata`, exactly as 3Speak's guide shows it (§7). */
export interface ThreeSpeakVideoBlock {
  platform: "3speak";
  url: string;
  reusable: false;
  thumbnail?: string;
  info: {
    platform: "3speak";
    /** The ASSET owner (the `?v=owner/…` half), not necessarily the Hive author. */
    author: string;
    /** The ASSET permlink, not the Hive post's. */
    permlink: string;
    title: string;
    duration?: number;
    sourceMap: { url: string; type: "thumbnail" }[];
  };
}

/** The video block for `owner`'s asset (always the session's account), with the post's title ("" for a Short). */
export function threeSpeakVideoBlock(owner: string, video: VideoInput, title: string): ThreeSpeakVideoBlock {
  const url = threeSpeakEmbedUrl(owner, video.asset);
  return {
    platform: "3speak",
    url,
    reusable: false,
    ...(video.thumbnail ? { thumbnail: video.thumbnail } : {}),
    info: {
      platform: "3speak",
      author: owner,
      permlink: video.asset,
      title,
      ...(video.duration !== null ? { duration: video.duration } : {}),
      sourceMap: video.thumbnail ? [{ url: video.thumbnail, type: "thumbnail" }] : [],
    },
  };
}

/**
 * The body of a post or snap carrying a video: the player's URL on its own line first (what other
 * front-ends detect, and what our renderer turns into the player), then the writer's text. A body
 * that already leads with that line (an edit of a video post) is not given a second one.
 */
export function videoBody(owner: string, asset: string, text: string): string {
  const url = threeSpeakEmbedUrl(owner, asset);
  const description = videoDescription(owner, asset, text).trim();
  return description === "" ? url : `${url}\n\n${description}`;
}

/** The text a writer edits for a video post: its body without the leading player line. */
export function videoDescription(owner: string, asset: string, body: string): string {
  const url = threeSpeakEmbedUrl(owner, asset);
  const trimmed = body.replace(/^\s+/, "");
  return trimmed.startsWith(url) ? trimmed.slice(url.length).replace(/^\s+/, "") : body;
}

/**
 * The mandatory reward split of a new post or snap carrying a 3Speak upload: 1 % to `encoder.pay`
 * and 10 % to `threespeakfund` (sorted by account name), every other option the chain's default.
 * Never sent with an edit: the chain fixes beneficiaries once set.
 */
export function threeSpeakCommentOptions(author: string, permlink: string): CommentOptionsOperation {
  return [
    "comment_options",
    {
      author,
      permlink,
      max_accepted_payout: "1000000.000 HBD",
      percent_hbd: 10000,
      allow_votes: true,
      allow_curation_rewards: true,
      extensions: [[0, { beneficiaries: THREESPEAK_BENEFICIARIES.map(({ account, weight }) => ({ account, weight })) }]],
    },
  ];
}

/** A post's or snap's operations: the comment, and the reward split when it is new and carries a video. */
export function withVideoOptions(comment: CommentOperation, video: VideoInput | null | undefined, isNew: boolean): PostingOperation[] {
  return video && isNew ? [comment, threeSpeakCommentOptions(comment[1].author, comment[1].permlink)] : [comment];
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * The 3Speak video a post's metadata carries for `owner`'s own asset (for editing it without losing
 * the block), or null: another platform, another owner's asset, or a URL that is not the canonical one.
 */
export function ownVideoOf(metadata: unknown, owner: string): VideoInput | null {
  const video = isRecord(metadata) ? metadata.video : undefined;
  if (!isRecord(video) || video.platform !== "3speak" || !isRecord(video.info)) return null;
  const { author, permlink, duration } = video.info;
  if (author !== owner || typeof permlink !== "string" || !isVideoAsset(permlink) || video.url !== threeSpeakEmbedUrl(owner, permlink)) return null;
  const parsed = videoInputSchema.safeParse({
    asset: permlink,
    thumbnail: typeof video.thumbnail === "string" ? video.thumbnail : null,
    duration: typeof duration === "number" && Number.isFinite(duration) ? Math.round(duration) : null,
  });
  return parsed.success ? parsed.data : null;
}

// ---------------------------------------------------------------------------------------------
// Checks in the browser before an upload

/**
 * The containers accepted, by what the file's first bytes say (3Speak takes anything ffmpeg reads;
 * these are what phones and cameras write). The browser's MIME type is not trusted: phones often
 * leave it empty for MOV and MKV.
 */
export type VideoContainer = "mp4" | "matroska" | "avi" | "asf" | "flv" | "mpeg-ts";

/** What the file picker offers (extensions as well: some phones give no MIME type). */
export const VIDEO_FILE_ACCEPT = "video/*,.mp4,.m4v,.mov,.mkv,.webm,.avi,.wmv,.flv,.ts,.mts,.3gp";

/** Bytes of the file's start the browser reads to tell its container (MPEG-TS needs its second packet's sync byte, at 188). */
export const VIDEO_SNIFF_BYTES = 192;
const TS_PACKET_BYTES = 188;

const startsWith = (bytes: Uint8Array, signature: readonly number[], offset = 0) =>
  bytes.length >= offset + signature.length && signature.every((byte, index) => bytes[offset + index] === byte);
const ascii = (text: string) => [...text].map((character) => character.charCodeAt(0));

/**
 * The container of a video file from its first bytes, or null for anything else (an image, a
 * document, a renamed file). MP4 / MOV / 3GP `····ftyp` (or a QuickTime `moov` / `mdat` / `wide`
 * first atom); Matroska and WebM `1A 45 DF A3`; AVI `RIFF····AVI `; WMV `30 26 B2 75`; FLV `FLV`;
 * MPEG-TS a sync byte `47` every 188 bytes (only the first is checked).
 */
export function sniffVideoContainer(bytes: Uint8Array): VideoContainer | null {
  if (["ftyp", "moov", "mdat", "wide", "free", "skip"].some((atom) => startsWith(bytes, ascii(atom), 4))) return "mp4";
  if (startsWith(bytes, [0x1a, 0x45, 0xdf, 0xa3])) return "matroska";
  if (startsWith(bytes, ascii("RIFF")) && startsWith(bytes, ascii("AVI "), 8)) return "avi";
  if (startsWith(bytes, [0x30, 0x26, 0xb2, 0x75, 0x8e, 0x66, 0xcf, 0x11])) return "asf";
  if (startsWith(bytes, ascii("FLV"))) return "flv";
  if (bytes.length > TS_PACKET_BYTES && bytes[0] === 0x47 && bytes[TS_PACKET_BYTES] === 0x47) return "mpeg-ts";
  return null;
}

/** Why a video cannot be uploaded or published, as the composer explains it. */
export type VideoUploadError =
  | "not-logged-in"
  | "wrong-type"
  | "too-large"
  | "too-long"
  | "not-portrait"
  | "upload-off"
  | "rate-limited"
  | "expired"
  | "unavailable"
  | "failed";

/** The file's own checks: its container and size for the mode. */
export function precheckVideoFile(size: number, head: Uint8Array, mode: VideoUploadMode): VideoUploadError | null {
  if (size === 0 || sniffVideoContainer(head) === null) return "wrong-type";
  if (size > VIDEO_UPLOAD_LIMITS[mode].maxBytes) return "too-large";
  return null;
}

/** What the browser could read of the video (null: no metadata, as some MOV files never give). */
export interface VideoFacts {
  durationSeconds: number;
  width: number;
  height: number;
}

/**
 * The mode's rules on what the browser read: a Short is at most 120 s and not landscape. A file
 * whose metadata could not be read passes (3Speak's own rule, the guide §9): its length is unknown.
 */
export function checkVideoFacts(facts: VideoFacts | null, mode: VideoUploadMode): VideoUploadError | null {
  if (facts === null) return null;
  const { maxSeconds } = VIDEO_UPLOAD_LIMITS[mode];
  if (maxSeconds !== null && Number.isFinite(facts.durationSeconds) && facts.durationSeconds > maxSeconds + 0.5) return "too-long";
  if (mode === "short" && facts.width > 0 && facts.height > 0 && facts.width > facts.height) return "not-portrait";
  return null;
}

/** A duration for the metadata: whole seconds, or null when unknown. */
export const durationOf = (facts: VideoFacts | null): number | null =>
  facts && Number.isFinite(facts.durationSeconds) && facts.durationSeconds > 0 ? Math.min(MAX_DURATION_SECONDS, Math.round(facts.durationSeconds)) : null;

/**
 * The chunk size of an upload (fixed for its whole session), as 3Speak's own client picks it for
 * the chunked path: small on a weak or unknown link (512 KB lands inside nginx's 300 s body timeout
 * at ~14 kbit/s), larger for large files.
 */
export function chunkSizeFor(size: number, weakLink: boolean): number {
  const KB = 1024;
  const MB = 1024 * KB;
  if (weakLink) return 512 * KB;
  if (size > 500 * MB) return 4 * MB;
  if (size > 50 * MB) return 2 * MB;
  return 1 * MB;
}

// ---------------------------------------------------------------------------------------------
// The record (video_upload) and the bridge to 3Speak

/**
 * An upload's life on our side (`video_upload.state`):
 * `token-issued` (our server minted the token) → `uploaded` (the browser finished and 3Speak knows
 * the asset) → `published-on-hive` (a post or snap carrying it was broadcast; the bridge call is
 * due) → `linked` (3Speak bound the asset to that post). `failed` from any state before `linked`
 * (abandoned, cancelled, the post on chain does not carry this asset, or the bridge gave up).
 */
export const VIDEO_UPLOAD_STATES = ["token-issued", "uploaded", "published-on-hive", "linked", "failed"] as const;
export type VideoUploadState = (typeof VIDEO_UPLOAD_STATES)[number];

/** Bridge attempts before giving up: with the delays below, about four days. */
export const MAX_BRIDGE_ATTEMPTS = 24;
const FIRST_RETRY_MS = 30_000;
const LONGEST_RETRY_MS = 6 * 3_600_000;

/** The wait before bridge attempt `attempts + 1`: 30 s, doubling, at most 6 hours. */
export const bridgeRetryDelayMs = (attempts: number): number => Math.min(LONGEST_RETRY_MS, FIRST_RETRY_MS * 2 ** Math.max(0, attempts));

/** Unfinished uploads are given up after these: a token is good for 30 minutes; an upload nobody publishes in a week is abandoned. */
export const ABANDON_TOKEN_AFTER_MS = 24 * 3_600_000;
export const ABANDON_UPLOAD_AFTER_MS = 7 * 86_400_000;

/** The tags 3Speak stores with the asset: the post's metadata tags, as strings, at most 10. */
export function bridgeTagsOf(metadata: unknown): string[] {
  const tags = isRecord(metadata) && Array.isArray(metadata.tags) ? metadata.tags : [];
  return tags.filter((tag): tag is string => typeof tag === "string" && tag.length > 0 && tag.length <= 64).slice(0, 10);
}
