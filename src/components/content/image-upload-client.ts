import { z } from "zod";

import { routes } from "@/config/routes";
import { precheckImageFile, type ImageUploadError, type ImageUploadResult } from "@/domain/media/image-upload";

/**
 * The browser side of the upload route (`routes.imageUpload()`): one file, checked for type and
 * size first (the server checks its bytes again), sent as multipart. Never throws.
 */

const ERRORS = ["not-logged-in", "too-large", "wrong-type", "rate-limited", "upload-off", "unavailable", "failed"] as const satisfies readonly ImageUploadError[];

const resultSchema = z.union([
  z.object({ ok: z.literal(true), url: z.url({ protocol: /^https$/ }) }),
  z.object({ ok: z.literal(false), error: z.enum(ERRORS) }),
]);

export async function uploadImageFile(file: File): Promise<ImageUploadResult> {
  const problem = precheckImageFile(file);
  if (problem) return { ok: false, error: problem };
  const form = new FormData();
  form.append("file", file);
  try {
    const response = await fetch(routes.imageUpload(), { method: "POST", body: form, cache: "no-store" });
    const parsed = resultSchema.safeParse(await response.json().catch(() => null));
    if (parsed.success) return parsed.data;
    return { ok: false, error: response.status === 413 ? "too-large" : "unavailable" };
  } catch {
    return { ok: false, error: "unavailable" };
  }
}
