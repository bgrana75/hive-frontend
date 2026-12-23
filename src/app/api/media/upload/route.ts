import { receiveImageUpload } from "@/domain/media/image-upload.data";

/**
 * Image upload from the composer: POST multipart with the image as `file` → `{ ok: true, url }` or
 * `{ ok: false, error }` (ImageUploadResult). Same origin and a session required; everything else
 * (limits, checks, signing, the hoster) is in the media DAL.
 */
export async function POST(request: Request) {
  const { status, result } = await receiveImageUpload(request);
  return Response.json(result, { status, headers: { "Cache-Control": "no-store" } });
}
