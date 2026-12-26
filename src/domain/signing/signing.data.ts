import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import type { CrossPostInput } from "@/domain/cross-post/cross-post";
import { checkCrossPostFor } from "@/domain/cross-post/cross-post.data";
import { getAppAuthorityStatus, invalidateAppAuthority } from "@/domain/app-authority/app-authority.data";
import type { VideoUploadMode } from "@/domain/media/video-upload";
import { isPublishableVideo } from "@/domain/media/video-upload.data";
import { hitRateLimit } from "@/domain/rate-limit/rate-limit.data";
import type { Session } from "@/domain/session/session";
import { getDb } from "@/server/db";
import { createLogger } from "@/server/logger";
import { signer, SignerError, type SignerErrorKind, type SigningContext } from "@/server/signer";

import { signingBuilder, type SigningAction, type SigningError, type SigningResult } from "./signing";
import { finishAudit, writeAudit as audit } from "./signing-audit.data";

/**
 * The signing DAL (docs/AUTH.md §4, §9): the only caller of the signer gateway. Every attempt goes
 * through the same checks, in this order, and is written to the audit (signing_audit):
 *
 * 1. the input is valid for the action's builder (the allow-list, src/domain/signing/signing.ts);
 * 2. the session is a Google session whose account is linked to it NOW (the link is read again);
 * 3. the signer is ready: kill switch off, the app account's key configured and valid;
 * 4. the app account is in the account's posting authority (briefly cached; refreshed on refusal);
 * 5. the action's own per-account limits, then the per-account and global ones (rate-limit.ts);
 * 6. a new post or snap carrying a 3Speak upload: the asset must be one our server issued a token
 *    of that kind for to this account, uploaded and not yet published (video_upload); only then does
 *    the gateway accept its reward split (SigningContext);
 * 7. a cross-post: the original, the target community and the derived permlink are checked again
 *    right now (`checkCrossPostFor`); only then does the gateway accept its declined payout; a new
 *    root post (the registry's `newRootPost`) tells the gateway so: only then may the author's own
 *    reblog of that community post follow it in the transaction;
 * 8. the operations are built here, for the session's account, and the gateway signs and sends them.
 *
 * The acting account is always `session.account`, which the caller took from the session.
 */

const log = createLogger("signing");

/** Whether the signer can sign at all right now (kill switch off, key configured). No I/O. */
export function isServerSigningReady(): boolean {
  return signer.status() === "ready";
}

const SIGNER_ERRORS: Record<SignerErrorKind, SigningError> = {
  "switched-off": "server-signing-off",
  "not-configured": "server-signing-off",
  "invalid-key": "server-signing-off",
  "not-allowed": "invalid-input",
  "rc-exhausted": "rc-exhausted",
  "authority-missing": "authority-missing",
  rejected: "failed",
  unavailable: "unavailable",
  "image-upload-off": "server-signing-off",
};

const videoOf = (input: unknown): { asset: string } | null => {
  const video = typeof input === "object" && input !== null && "video" in input ? input.video : null;
  return typeof video === "object" && video !== null && "asset" in video && typeof video.asset === "string" ? { asset: video.asset } : null;
};

/**
 * What our records confirm for a new post carrying a 3Speak upload: its asset, when it was issued
 * to `account` for this kind of post and is uploaded and unpublished; null when it is not (refused).
 * Every other action, and a post without a video, gets an empty context (no reward split allowed).
 */
async function videoContext(account: string, mode: VideoUploadMode | undefined, input: unknown): Promise<SigningContext | null> {
  const video = videoOf(input);
  if (mode === undefined || video === null) return {};
  return (await isPublishableVideo(account, video.asset, mode)) ? { issuedVideoAssets: [video.asset] } : null;
}

/**
 * What the gateway may accept beyond plain operations for `action`: a cross-post's checked original
 * (`crossPostContext`), else a 3Speak upload's asset (`videoContext`), plus, for the action that
 * publishes a new root post (the registry's `newRootPost`), that fact (its author's own reblog may
 * follow it); null when the check refuses.
 */
async function signingContext(account: string, action: SigningAction, input: unknown): Promise<SigningContext | null> {
  const { video: mode, newRootPost } = signingBuilder(action);
  if (action !== "crossPost") {
    const context = await videoContext(account, mode, input);
    return context !== null && newRootPost ? { ...context, newRootPost } : context;
  }
  const crossPost = input as CrossPostInput;
  const check = await checkCrossPostFor(account, crossPost);
  return check.ok ? { crossPost: { original: check.original, community: crossPost.community } } : null;
}

/**
 * Builds, signs and broadcasts `action` for the session's account with the app account's key.
 * Never throws for expected refusals; throws only when the database is unreachable (then nothing
 * was signed, because the audit row is written first).
 */
export async function signForUser(session: Session, action: SigningAction, rawInput: unknown): Promise<SigningResult> {
  const account = session.account;
  const builder = signingBuilder(action);
  const parsed = builder.input.safeParse(rawInput);
  if (!parsed.success) {
    await audit(account, action, {}, "refused", "invalid-input");
    return { ok: false, error: "invalid-input" };
  }
  const detail = parsed.data as Prisma.InputJsonValue;
  const refuse = async (error: SigningError): Promise<SigningResult> => {
    await audit(account, action, detail, "refused", error);
    return { ok: false, error };
  };

  if (session.method !== "google") return refuse("not-linked");
  const link = await getDb().accountLink.findUnique({ where: { account }, select: { account: true } });
  if (!link) return refuse("not-linked");
  if (!isServerSigningReady()) return refuse("server-signing-off");

  let status: Awaited<ReturnType<typeof getAppAuthorityStatus>>;
  try {
    status = await getAppAuthorityStatus(account);
  } catch {
    return refuse("unavailable");
  }
  if (status !== "granted") return refuse("authority-missing");

  const limits = [
    ...builder.limits.map((bucket) => [bucket, `account:${account}`] as const),
    ["serverSignAccount", `account:${account}`] as const,
    ["serverSignGlobal", "all"] as const,
  ];
  for (const [bucket, subject] of limits) {
    if (!(await hitRateLimit(bucket, subject)).allowed) return refuse("rate-limited");
  }

  const context = await signingContext(account, action, parsed.data);
  if (context === null) return refuse("invalid-input");

  const operations = builder.build(account, parsed.data);
  const auditId = await audit(account, action, detail, "started");
  try {
    const { txId } = await signer.signAndBroadcast(operations, account, context);
    await finishAudit(auditId, "broadcast", null, txId);
    return { ok: true, txId };
  } catch (error) {
    const kind: SignerErrorKind = error instanceof SignerError ? error.kind : "unavailable";
    const txId = error instanceof SignerError ? error.txId : null;
    const rule = error instanceof SignerError ? error.rule : null;
    if (!(error instanceof SignerError)) log.error(`signAndBroadcast failed: ${error instanceof Error ? error.name : "unknown"}`);
    await finishAudit(auditId, txId ? "failed" : "refused", rule ?? kind, txId);
    if (kind === "authority-missing") invalidateAppAuthority(account);
    return { ok: false, error: rule ?? SIGNER_ERRORS[kind] };
  }
}
