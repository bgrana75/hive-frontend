import "server-only";

import { signer, SignerError } from "@/server/signer";

/**
 * The image hoster's upload signature, for the media DAL (`src/domain/media/image-upload.data.ts`),
 * which may not reach the signer gateway itself (`boundaries/signer`). The gateway hashes the bytes
 * with the hoster's challenge and signs that, under the app account's name; nothing else can be
 * signed this way. The signature is a credential for this one file: pass it to the hoster and
 * nowhere else (no logs, no database, no response to the browser).
 */
export type ImageSignature = { ok: true; account: string; signature: string } | { ok: false; error: "upload-off" | "failed" };

export function signImageForUpload(image: Uint8Array): ImageSignature {
  try {
    return { ok: true, ...signer.signImageUpload(image) };
  } catch (error) {
    if (error instanceof SignerError && error.kind !== "not-allowed") return { ok: false, error: "upload-off" };
    return { ok: false, error: "failed" };
  }
}

