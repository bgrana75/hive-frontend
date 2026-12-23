/**
 * Image uploads from the composer (docs/AUTH.md §9 "Image uploads"): the rules both sides share.
 * Pure; the server side is `image-upload.data.ts`, the browser side `image-upload-client.ts` and
 * `use-image-upload.ts` in src/components/content.
 *
 * Files are stored on the Hive image hoster (openhive-network/imagehoster) under the app account's
 * name: the hoster accepts only keys listed directly in an account's key authorities, so the app
 * cannot upload "as" the user. Every upload is audited with the user's account on our side.
 */

/** The image types accepted, by what the file's first bytes say (never the browser's MIME type). */
export const UPLOAD_IMAGE_TYPES = {
  jpeg: { mime: "image/jpeg", extension: "jpg" },
  png: { mime: "image/png", extension: "png" },
  gif: { mime: "image/gif", extension: "gif" },
  webp: { mime: "image/webp", extension: "webp" },
} as const;

export type UploadImageType = keyof typeof UPLOAD_IMAGE_TYPES;

/** The hoster's own limit (`max_image_size` in its default config): 15 MB. */
export const IMAGE_HOSTER_MAX_BYTES = 15_000_000;
/** Our cap on a file as sent by the browser, below the hoster's: phones' photos fit, a video does not. */
export const MAX_UPLOAD_BYTES = Math.min(IMAGE_HOSTER_MAX_BYTES, 10_000_000);

/** Why an upload did not happen, as the composer explains it. */
export type ImageUploadError =
  | "not-logged-in"
  | "too-large"
  | "wrong-type"
  | "rate-limited"
  | "upload-off"
  | "unavailable"
  | "failed";

export type ImageUploadResult = { ok: true; url: string } | { ok: false; error: ImageUploadError };

const startsWith = (bytes: Uint8Array, signature: readonly number[], offset = 0) =>
  bytes.length >= offset + signature.length && signature.every((byte, index) => bytes[offset + index] === byte);

const ascii = (text: string) => [...text].map((character) => character.charCodeAt(0));

/**
 * The image type of a file from its magic bytes, or null for anything else (SVG, HEIC, video,
 * text, a renamed file). JPEG `FF D8 FF`; PNG `89 50 4E 47 0D 0A 1A 0A`; GIF `GIF87a` / `GIF89a`;
 * WebP `RIFF····WEBP`.
 */
export function sniffImageType(bytes: Uint8Array): UploadImageType | null {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "jpeg";
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "png";
  if (startsWith(bytes, ascii("GIF87a")) || startsWith(bytes, ascii("GIF89a"))) return "gif";
  if (startsWith(bytes, ascii("RIFF")) && startsWith(bytes, ascii("WEBP"), 8)) return "webp";
  return null;
}

/** A quick check in the browser before sending (the server checks the bytes again): type and size. */
export function precheckImageFile(file: { type: string; size: number }): ImageUploadError | null {
  const types: readonly string[] = Object.values(UPLOAD_IMAGE_TYPES).map(({ mime }) => mime);
  if (!types.includes(file.type)) return "wrong-type";
  if (file.size > MAX_UPLOAD_BYTES) return "too-large";
  return null;
}

/** What the file picker offers. */
export const IMAGE_FILE_ACCEPT = Object.values(UPLOAD_IMAGE_TYPES)
  .map(({ mime }) => mime)
  .join(",");

/** The file name the hoster puts at the end of the URL: generic, so a user's own file name never leaks. */
export const uploadFileName = (type: UploadImageType) => `image.${UPLOAD_IMAGE_TYPES[type].extension}`;

/** An uploaded image in the text. */
export const imageMarkdown = (url: string) => `![](${url})`;

/** The text standing in for an image while it uploads; `label` is unique within the text ("Uploading image 2…"). */
export const uploadPlaceholder = (label: string) => `![${label}]()`;

/**
 * `text` with `placeholder` inserted at `at` (a caret position) on its own line, and where the caret
 * goes after it.
 */
export function insertPlaceholder(text: string, at: number, placeholder: string): { text: string; caret: number } {
  const position = Math.max(0, Math.min(at, text.length));
  const before = text.slice(0, position);
  const after = text.slice(position);
  const lead = before === "" || before.endsWith("\n") ? "" : "\n";
  const trail = after.startsWith("\n") ? "" : "\n";
  const inserted = `${lead}${placeholder}${trail}`;
  return { text: before + inserted + after, caret: position + inserted.length };
}

/** `text` with `placeholder` replaced by `replacement`; the text unchanged when the writer removed it. */
export function replacePlaceholder(text: string, placeholder: string, replacement: string): string {
  return text.includes(placeholder) ? text.replace(placeholder, replacement) : text;
}

/** `text` without `placeholder` (a failed upload) and the line break inserted with it. */
export function removePlaceholder(text: string, placeholder: string): string {
  if (!text.includes(placeholder)) return text;
  return text.includes(`${placeholder}\n`) ? text.replace(`${placeholder}\n`, "") : text.replace(placeholder, "");
}
