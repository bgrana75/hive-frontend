"use server";

import { z } from "zod";

import { hitRateLimit } from "@/domain/rate-limit/rate-limit.data";
import type { ActionResult } from "@/domain/session/session";
import { authorizeAction } from "@/domain/session/session.data";
import { createLogger } from "@/server/logger";
import { siteOrigin } from "@/server/request";

import { isVideoAsset, type VideoUploadMode } from "./video-upload";
import { abandonVideoUpload, confirmVideoUploaded, issueVideoUpload, type IssuedVideoUpload } from "./video-upload.data";

/**
 * The composer's three calls about a video upload (docs/AUTH.md §9 "Video uploads"). The account is
 * ALWAYS the session's (`authorizeAction`): 3Speak trusts the owner our key names, so it is never
 * taken from input. Errors are stable codes (`VideoUploadError`).
 */

const log = createLogger("video-upload.actions");

const modeSchema = z.enum(["short", "long"]);
const assetSchema = z.string().refine(isVideoAsset);

/** A single-use token for one upload by the session's account, and the host to send the bytes to. */
export async function requestVideoUpload(mode: VideoUploadMode): Promise<ActionResult<IssuedVideoUpload>> {
  const parsed = modeSchema.safeParse(mode);
  if (!parsed.success) return { success: false, error: "failed" };
  const auth = await authorizeAction();
  if (!auth.ok) return { success: false, error: "not-logged-in" };
  try {
    const issued = await issueVideoUpload(auth.session.account, parsed.data, await siteOrigin());
    return issued.ok ? { success: true, data: issued.value } : { success: false, error: issued.error };
  } catch (error) {
    log.error(`requestVideoUpload failed: ${error instanceof Error ? error.name : "unknown"}`);
    return { success: false, error: "unavailable" };
  }
}

/** The browser finished sending the bytes of `asset`: publishing it is allowed from now on. */
export async function confirmVideoUpload(asset: string): Promise<ActionResult> {
  const parsed = assetSchema.safeParse(asset);
  if (!parsed.success) return { success: false, error: "failed" };
  const auth = await authorizeAction();
  if (!auth.ok) return { success: false, error: "not-logged-in" };
  try {
    if (!(await hitRateLimit("videoUploadReport", `account:${auth.session.account}`)).allowed) return { success: false, error: "rate-limited" };
    const confirmed = await confirmVideoUploaded(auth.session.account, parsed.data);
    return confirmed.ok ? { success: true, data: undefined } : { success: false, error: confirmed.error };
  } catch (error) {
    log.error(`confirmVideoUpload failed: ${error instanceof Error ? error.name : "unknown"}`);
    return { success: false, error: "unavailable" };
  }
}

/** The writer cancelled or removed the upload before publishing. Best effort. */
export async function cancelVideoUpload(asset: string): Promise<ActionResult> {
  const parsed = assetSchema.safeParse(asset);
  if (!parsed.success) return { success: false, error: "failed" };
  const auth = await authorizeAction();
  if (!auth.ok) return { success: false, error: "not-logged-in" };
  try {
    if (!(await hitRateLimit("videoUploadReport", `account:${auth.session.account}`)).allowed) return { success: false, error: "rate-limited" };
    await abandonVideoUpload(auth.session.account, parsed.data);
    return { success: true, data: undefined };
  } catch (error) {
    log.error(`cancelVideoUpload failed: ${error instanceof Error ? error.name : "unknown"}`);
    return { success: false, error: "unavailable" };
  }
}
