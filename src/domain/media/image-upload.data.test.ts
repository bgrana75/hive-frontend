import sharp from "sharp";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  audits: [] as { kind: string; args: unknown[] }[],
  authorize: vi.fn(async (): Promise<{ ok: true; session: { account: string } } | { ok: false; error: string }> => ({ ok: true, session: { account: "alice" } })),
  hitRateLimit: vi.fn(async (bucket: string, subject: string) => {
    void bucket;
    void subject;
    return { allowed: true };
  }),
  sign: vi.fn((image: Uint8Array): { ok: true; account: string; signature: string } | { ok: false; error: "upload-off" | "failed" } => {
    void image;
    return { ok: true, account: "hivebrapp", signature: "ab".repeat(65) };
  }),
  upload: vi.fn(async (upload: { image: Uint8Array; fileName: string; contentType: string }) => {
    void upload;
    return "https://images.example/DQm1/image.jpg";
  }),
}));

vi.mock("@/domain/session/session.data", () => ({ authorizeAction: m.authorize }));
vi.mock("@/domain/rate-limit/rate-limit.data", () => ({ hitRateLimit: m.hitRateLimit }));
vi.mock("@/domain/signing/image-signing.data", () => ({ signImageForUpload: m.sign }));
vi.mock("@/server/logger", () => ({ createLogger: () => ({ error: () => undefined }) }));
vi.mock("./image-upload-audit.data", () => ({
  writeImageUploadAudit: vi.fn(async (...args: unknown[]) => {
    m.audits.push({ kind: "write", args });
    return BigInt(7);
  }),
  finishImageUploadAudit: vi.fn(async (...args: unknown[]) => {
    m.audits.push({ kind: "finish", args });
  }),
}));
vi.mock("@/server/image-hoster", async () => {
  class ImageHosterError extends Error {
    constructor(
      readonly kind: string,
      readonly hosterError: string | null = null,
    ) {
      super(kind);
    }
  }
  return { ImageHosterError, uploadToImageHoster: m.upload };
});

import { ImageHosterError } from "@/server/image-hoster";

import { MAX_UPLOAD_BYTES } from "./image-upload";
import { receiveImageUpload, stripImageMetadata, uploadImage } from "./image-upload.data";

/** Image uploads on the server: checks, metadata stripping, audit, signing and the hoster, all mocked but sharp. */

const GPS = { IFD0: { Make: "PhoneCo", Model: "Phone 9" }, IFD3: { GPSLatitudeRef: "N", GPSLatitude: "48/1 51/1 0/1", GPSLongitudeRef: "E", GPSLongitude: "2/1 21/1 0/1" } };

const photo = async () =>
  new Uint8Array(await sharp({ create: { width: 8, height: 6, channels: 3, background: { r: 128, g: 128, b: 128 } } }).jpeg().withExif(GPS).toBuffer());

const request = (body: BodyInit | null, headers: Record<string, string> = {}) =>
  new Request("https://app.example/api/media/upload", { method: "POST", body, headers });

const formWith = (bytes: Uint8Array, type = "image/jpeg") => {
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(bytes)], { type }), "IMG_0001 at home.jpg");
  return form;
};

beforeEach(() => {
  m.audits = [];
  for (const mock of [m.authorize, m.hitRateLimit, m.sign, m.upload]) mock.mockClear();
});

describe("stripImageMetadata", () => {
  it("removes EXIF (camera, GPS position) from a JPEG and keeps the picture", async () => {
    const input = await photo();
    expect((await sharp(input).metadata()).exif).toBeDefined();
    const clean = await stripImageMetadata(input, "jpeg");
    const meta = await sharp(clean!).metadata();
    expect(meta.exif).toBeUndefined();
    expect([meta.width, meta.height, meta.format]).toEqual([8, 6, "jpeg"]);
    expect(Buffer.from(clean!).includes(Buffer.from("PhoneCo"))).toBe(false);
  });

  it("removes it from WebP and PNG too; GIF passes as it is; bytes that do not decode give null", async () => {
    const webp = new Uint8Array(await sharp({ create: { width: 4, height: 4, channels: 3, background: { r: 0, g: 0, b: 0 } } }).webp().withExif(GPS).toBuffer());
    expect((await sharp((await stripImageMetadata(webp, "webp"))!).metadata()).exif).toBeUndefined();
    const png = new Uint8Array(await sharp({ create: { width: 4, height: 4, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 1 } } }).png().withExif(GPS).toBuffer());
    expect((await sharp((await stripImageMetadata(png, "png"))!).metadata()).exif).toBeUndefined();
    const gif = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0]);
    expect(await stripImageMetadata(gif, "gif")).toBe(gif);
    expect(await stripImageMetadata(new Uint8Array([0xff, 0xd8, 0xff, 0, 1, 2]), "jpeg")).toBeNull();
  });
});

describe("uploadImage", () => {
  it("strips, audits first, signs the cleaned bytes, uploads them under a generic name and records the URL", async () => {
    const input = await photo();
    expect(await uploadImage("alice", input)).toEqual({ ok: true, url: "https://images.example/DQm1/image.jpg" });
    const signed = m.sign.mock.calls[0][0];
    expect((await sharp(signed).metadata()).exif).toBeUndefined();
    expect(m.upload).toHaveBeenCalledWith(expect.objectContaining({ account: "hivebrapp", image: signed, fileName: "image.jpg", contentType: "image/jpeg" }));
    expect(m.audits).toEqual([
      { kind: "write", args: [{ account: "alice", sizeBytes: input.byteLength, contentType: "image/jpeg", outcome: "started" }] },
      { kind: "finish", args: [BigInt(7), "uploaded", null, "https://images.example/DQm1/image.jpg"] },
    ]);
  });

  it("refuses SVG and other bytes, and files over the cap, before signing (audited as refused)", async () => {
    expect(await uploadImage("alice", new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>"))).toEqual({ ok: false, error: "wrong-type" });
    expect(await uploadImage("alice", new Uint8Array(MAX_UPLOAD_BYTES + 1))).toEqual({ ok: false, error: "too-large" });
    expect(m.sign).not.toHaveBeenCalled();
    expect(m.audits.map(({ args }) => (args[0] as { outcome: string; reason: string }).reason)).toEqual(["wrong-type", "too-large"]);
  });

  it("uploads off: nothing reaches the hoster", async () => {
    m.sign.mockReturnValueOnce({ ok: false, error: "upload-off" });
    expect(await uploadImage("alice", await photo())).toEqual({ ok: false, error: "upload-off" });
    expect(m.upload).not.toHaveBeenCalled();
    expect(m.audits.at(-1)).toEqual({ kind: "finish", args: [BigInt(7), "failed", "upload-off", null] });
  });

  it("the hoster's refusals become the user's plain reasons; the audit keeps the hoster's name", async () => {
    const cases: [string, string][] = [
      ["quota", "rate-limited"],
      ["too-large", "too-large"],
      ["invalid-image", "wrong-type"],
      ["refused", "unavailable"],
      ["unavailable", "unavailable"],
    ];
    for (const [kind, error] of cases) {
      m.upload.mockRejectedValueOnce(new ImageHosterError(kind as ImageHosterError["kind"], "name"));
      expect(await uploadImage("alice", await photo())).toEqual({ ok: false, error });
      expect(m.audits.at(-1)).toEqual({ kind: "finish", args: [BigInt(7), "failed", `${kind}:name`, null] });
    }
  });
});

describe("receiveImageUpload", () => {
  it("needs a session (and the same origin) before anything else", async () => {
    m.authorize.mockResolvedValueOnce({ ok: false, error: "not-logged-in" });
    expect(await receiveImageUpload(request(formWith(await photo())))).toEqual({ status: 401, result: { ok: false, error: "not-logged-in" } });
    m.authorize.mockResolvedValueOnce({ ok: false, error: "forbidden-origin" });
    expect((await receiveImageUpload(request(formWith(await photo())))).status).toBe(403);
    expect(m.hitRateLimit).not.toHaveBeenCalled();
  });

  it("applies the per-account limits, then the global ones; the account comes from the session", async () => {
    const response = await receiveImageUpload(request(formWith(await photo())));
    expect(response).toEqual({ status: 200, result: { ok: true, url: "https://images.example/DQm1/image.jpg" } });
    expect(m.hitRateLimit.mock.calls).toEqual([
      ["imageUploadTenMinutes", "alice"],
      ["imageUploadDay", "alice"],
      ["imageUploadGlobalMinute", "all"],
      ["imageUploadGlobalDay", "all"],
    ]);
    m.hitRateLimit.mockResolvedValueOnce({ allowed: false });
    expect(await receiveImageUpload(request(formWith(await photo())))).toEqual({ status: 429, result: { ok: false, error: "rate-limited" } });
  });

  it("refuses a declared size over the cap unread, a missing file, and a lying MIME type", async () => {
    expect((await receiveImageUpload(request(null, { "content-length": String(MAX_UPLOAD_BYTES * 2) }))).result).toEqual({ ok: false, error: "too-large" });
    expect(m.authorize).not.toHaveBeenCalled();
    expect((await receiveImageUpload(request(new FormData()))).result).toEqual({ ok: false, error: "wrong-type" });
    const svg = new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>");
    expect(await receiveImageUpload(request(formWith(svg, "image/png")))).toEqual({ status: 415, result: { ok: false, error: "wrong-type" } });
  });
});
