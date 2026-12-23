import "server-only";

import { z } from "zod";

import { env } from "@/config/env";

/**
 * The gateway to the Hive image hoster (openhive-network/imagehoster; `IMAGE_HOSTER_URL`, default
 * images.hive.blog). One call: `POST /<account>/<signature>` with the file as the one multipart
 * part, answered `{ "url": … }` or `{ "error": { "name": … } }`. Never caches; one attempt, with a
 * timeout. Only `src/domain/media/image-upload.data.ts` calls it. The signature is a credential for
 * this one file: it goes into the request path and nowhere else (never logged, never in an error).
 */

/** How long one upload may take, end to end. */
export const IMAGE_HOSTER_TIMEOUT_MS = 30_000;

export type ImageHosterErrorKind =
  /** The hoster refused the file as too large (`payload_too_large`). */
  | "too-large"
  /** The hoster could not read the file as an image (`invalid_image`). */
  | "invalid-image"
  /** The app account's upload quota at the hoster is used up (`qouta_exceeded`, sic). */
  | "quota"
  /**
   * The hoster refused the app account: a signature it does not accept, an account it does not
   * know, a reputation or blacklist refusal. Something to fix on our side, not the user's.
   */
  | "refused"
  /** No answer, a timeout, a server error or an answer we cannot read. */
  | "unavailable";

export class ImageHosterError extends Error {
  readonly kind: ImageHosterErrorKind;
  /** The hoster's error name when it gave one (`invalid_signature`), for our logs. */
  readonly hosterError: string | null;

  constructor(kind: ImageHosterErrorKind, hosterError: string | null = null) {
    super(`image hoster: ${kind}${hosterError ? ` (${hosterError})` : ""}`);
    this.name = "ImageHosterError";
    this.kind = kind;
    this.hosterError = hosterError;
  }
}

const successSchema = z.object({ url: z.url({ protocol: /^https$/ }) });
const errorSchema = z.object({ error: z.object({ name: z.string().max(100) }) });

const ERROR_KINDS: Readonly<Record<string, ImageHosterErrorKind>> = {
  payload_too_large: "too-large",
  invalid_image: "invalid-image",
  qouta_exceeded: "quota",
  quota_exceeded: "quota",
};

export interface ImageUpload {
  /** The account the signature is for (the app account). */
  account: string;
  /** The 130-hex signature over the hoster's challenge for exactly `image`. */
  signature: string;
  image: Uint8Array;
  /** Shown at the end of the stored URL. */
  fileName: string;
  contentType: string;
}

/**
 * Uploads one image and returns its URL on the hoster. The URL must be an https URL on the
 * hoster's own origin; anything else counts as unreadable. Throws ImageHosterError.
 */
export async function uploadToImageHoster(upload: ImageUpload, { baseUrl = env.IMAGE_HOSTER_URL, timeoutMs = IMAGE_HOSTER_TIMEOUT_MS } = {}): Promise<string> {
  const base = new URL(baseUrl);
  const endpoint = new URL(`/${encodeURIComponent(upload.account)}/${encodeURIComponent(upload.signature)}`, base);
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(upload.image)], { type: upload.contentType }), upload.fileName);

  let response: Response;
  try {
    response = await fetch(endpoint, { method: "POST", body: form, cache: "no-store", signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    throw new ImageHosterError("unavailable");
  }
  const body: unknown = await response.json().catch(() => null);

  if (response.ok) {
    const parsed = successSchema.safeParse(body);
    if (!parsed.success || new URL(parsed.data.url).origin !== base.origin) throw new ImageHosterError("unavailable", "unexpected-response");
    return parsed.data.url;
  }
  const name = errorSchema.safeParse(body).data?.error.name ?? null;
  if (name !== null && ERROR_KINDS[name]) throw new ImageHosterError(ERROR_KINDS[name], name);
  if (response.status === 413) throw new ImageHosterError("too-large", name);
  if (response.status === 429) throw new ImageHosterError("quota", name);
  if (response.status >= 500 || name === null) throw new ImageHosterError("unavailable", name ?? `http-${response.status}`);
  throw new ImageHosterError("refused", name);
}
