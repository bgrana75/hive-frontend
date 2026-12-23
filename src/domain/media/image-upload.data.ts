import "server-only";

import sharp from "sharp";

import { hitRateLimit } from "@/domain/rate-limit/rate-limit.data";
import type { RateLimitBucket } from "@/domain/rate-limit/rate-limit";
import { authorizeAction } from "@/domain/session/session.data";
import { signImageForUpload } from "@/domain/signing/image-signing.data";
import { ImageHosterError, uploadToImageHoster } from "@/server/image-hoster";
import { createLogger } from "@/server/logger";

import { finishImageUploadAudit, writeImageUploadAudit } from "./image-upload-audit.data";
import {
  IMAGE_HOSTER_MAX_BYTES,
  MAX_UPLOAD_BYTES,
  sniffImageType,
  UPLOAD_IMAGE_TYPES,
  uploadFileName,
  type ImageUploadError,
  type ImageUploadResult,
  type UploadImageType,
} from "./image-upload";

/**
 * Image uploads from the composer (docs/AUTH.md §9 "Image uploads"), for any logged-in user, wallet
 * or Google: the file is checked by its bytes, its metadata (EXIF, GPS, camera) stripped, the
 * attempt audited with the user's account, and it is signed with the app account's key and stored
 * on the image hoster under the app account's name. Logs never hold the image, the signature or
 * the key; the hoster's own error name at most.
 */

const log = createLogger("image-upload");

/** Multipart framing around the file: a request larger than the file cap plus this is refused unread. */
const MULTIPART_OVERHEAD_BYTES = 64 * 1024;

/** Per account, then for everyone together (the hoster's quota is the app account's, shared by all). */
const ACCOUNT_LIMITS: readonly RateLimitBucket[] = ["imageUploadTenMinutes", "imageUploadDay"];
const GLOBAL_LIMITS: readonly RateLimitBucket[] = ["imageUploadGlobalMinute", "imageUploadGlobalDay"];

/** The upload route's answer: an HTTP status and the result the browser reads. */
export interface ImageUploadResponse {
  status: number;
  result: ImageUploadResult;
}

const refusal = (status: number, error: ImageUploadError): ImageUploadResponse => ({ status, result: { ok: false, error } });

const STATUS: Record<ImageUploadError, number> = {
  "not-logged-in": 401,
  "too-large": 413,
  "wrong-type": 415,
  "rate-limited": 429,
  "upload-off": 503,
  unavailable: 502,
  failed: 500,
};

/**
 * The upload route (`POST /api/media/upload`, the file as the multipart part `file`): same origin
 * and a session first, then the limits, then the body (refused unread when its declared size is too
 * large), then `uploadImage` for the session's account. Never throws.
 */
export async function receiveImageUpload(request: Request): Promise<ImageUploadResponse> {
  try {
    const declared = Number(request.headers.get("content-length"));
    if (Number.isFinite(declared) && declared > MAX_UPLOAD_BYTES + MULTIPART_OVERHEAD_BYTES) return refusal(413, "too-large");

    const authorized = await authorizeAction();
    if (!authorized.ok) return refusal(authorized.error === "forbidden-origin" ? 403 : 401, "not-logged-in");
    const account = authorized.session.account;

    for (const bucket of ACCOUNT_LIMITS) {
      if (!(await hitRateLimit(bucket, account)).allowed) return refusal(429, "rate-limited");
    }
    for (const bucket of GLOBAL_LIMITS) {
      if (!(await hitRateLimit(bucket, "all")).allowed) return refusal(429, "rate-limited");
    }

    const form = await request.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof Blob)) return refusal(400, "wrong-type");
    if (file.size > MAX_UPLOAD_BYTES) return refusal(413, "too-large");

    const result = await uploadImage(account, new Uint8Array(await file.arrayBuffer()));
    return { status: result.ok ? 200 : STATUS[result.error], result };
  } catch (error) {
    log.error(`receiveImageUpload failed: ${error instanceof Error ? error.name : "unknown"}`);
    return refusal(500, "failed");
  }
}

/**
 * Uploads `bytes` for `account` (the session's): checks, strips metadata, audits, signs, stores.
 * Throws only when the database is unreachable (then nothing was signed: the audit row comes first).
 */
export async function uploadImage(account: string, bytes: Uint8Array): Promise<ImageUploadResult> {
  const type = sniffImageType(bytes);
  const audit = { account, sizeBytes: bytes.byteLength, contentType: type ? UPLOAD_IMAGE_TYPES[type].mime : null };
  const refuse = async (error: ImageUploadError): Promise<ImageUploadResult> => {
    await writeImageUploadAudit({ ...audit, outcome: "refused", reason: error });
    return { ok: false, error };
  };
  if (bytes.byteLength > MAX_UPLOAD_BYTES) return refuse("too-large");
  if (type === null) return refuse("wrong-type");

  const clean = await stripImageMetadata(bytes, type);
  if (clean === null) return refuse("wrong-type");
  if (clean.byteLength > IMAGE_HOSTER_MAX_BYTES) return refuse("too-large");

  const id = await writeImageUploadAudit({ ...audit, outcome: "started" });
  const signed = signImageForUpload(clean);
  if (!signed.ok) {
    await finishImageUploadAudit(id, "failed", signed.error, null);
    return { ok: false, error: signed.error === "upload-off" ? "upload-off" : "failed" };
  }
  try {
    const url = await uploadToImageHoster({
      account: signed.account,
      signature: signed.signature,
      image: clean,
      fileName: uploadFileName(type),
      contentType: UPLOAD_IMAGE_TYPES[type].mime,
    });
    await finishImageUploadAudit(id, "uploaded", null, url);
    return { ok: true, url };
  } catch (error) {
    const kind = error instanceof ImageHosterError ? error.kind : "unavailable";
    const reason = error instanceof ImageHosterError && error.hosterError ? `${kind}:${error.hosterError}` : kind;
    await finishImageUploadAudit(id, "failed", reason, null);
    if (kind === "refused") log.error(`image hoster refused the app account: ${reason}`);
    return { ok: false, error: HOSTER_ERRORS[kind] };
  }
}

const HOSTER_ERRORS: Record<ImageHosterError["kind"], ImageUploadError> = {
  "too-large": "too-large",
  "invalid-image": "wrong-type",
  quota: "rate-limited",
  refused: "unavailable",
  unavailable: "unavailable",
};

/**
 * The image re-encoded without its metadata (EXIF, GPS position, camera, XMP), keeping only the
 * colour profile; JPEG turned upright first (EXIF orientation), animated WebP kept animated. GIF has
 * no EXIF and is passed as it is (re-encoding would cost its palette and frames). Null when the bytes
 * do not decode as the image they claim to be.
 */
export async function stripImageMetadata(bytes: Uint8Array, type: UploadImageType): Promise<Uint8Array | null> {
  if (type === "gif") return bytes;
  try {
    const input = sharp(bytes, { animated: type === "webp", failOn: "error" });
    const output =
      type === "jpeg"
        ? input.autoOrient().keepIccProfile().jpeg({ quality: 90 })
        : type === "png"
          ? input.keepIccProfile().png()
          : input.keepIccProfile().webp({ quality: 90 });
    return new Uint8Array(await output.toBuffer());
  } catch {
    return null;
  }
}
