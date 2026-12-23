import { afterEach, describe, expect, it, vi } from "vitest";

import { ImageHosterError, uploadToImageHoster, type ImageUpload } from "./index";

/** The image hoster gateway against a mocked fetch: nothing is sent anywhere. */

const BASE = "https://images.example";
const SIGNATURE = "1f".repeat(65);
const upload: ImageUpload = { account: "hivebrapp", signature: SIGNATURE, image: new Uint8Array([1, 2, 3]), fileName: "image.png", contentType: "image/png" };

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function mockFetch(reply: Response | Error) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    void input;
    void init;
    if (reply instanceof Error) throw reply;
    return reply;
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const failure = async (reply: Response | Error) => {
  mockFetch(reply);
  return uploadToImageHoster(upload, { baseUrl: BASE }).then(
    () => null,
    (error: unknown) => error,
  );
};

afterEach(() => vi.unstubAllGlobals());

describe("uploadToImageHoster", () => {
  it("posts the file as one multipart part to /<account>/<signature> and returns the URL", async () => {
    const fetchMock = mockFetch(json({ url: `${BASE}/DQmHash/image.png` }));
    expect(await uploadToImageHoster(upload, { baseUrl: BASE })).toBe(`${BASE}/DQmHash/image.png`);
    const [endpoint, init] = fetchMock.mock.calls[0];
    expect(String(endpoint)).toBe(`${BASE}/hivebrapp/${SIGNATURE}`);
    expect(init?.method).toBe("POST");
    const form = init?.body as FormData;
    const file = form.get("file") as File;
    expect(file.name).toBe("image.png");
    expect(file.type).toBe("image/png");
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(upload.image);
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it("maps the hoster's refusals to kinds, never echoing the signature", async () => {
    const cases: [Response, string][] = [
      [json({ error: { name: "payload_too_large" } }, 413), "too-large"],
      [json({ error: { name: "invalid_image" } }, 400), "invalid-image"],
      [json({ error: { name: "qouta_exceeded" } }, 429), "quota"],
      [json({ error: { name: "invalid_signature" } }, 400), "refused"],
      [json({ error: { name: "deplorable" } }, 403), "refused"],
      [json({ error: { name: "internal_error" } }, 500), "unavailable"],
      [new Response("<html>bad gateway</html>", { status: 502 }), "unavailable"],
      [new Response("too big", { status: 413 }), "too-large"],
    ];
    for (const [reply, kind] of cases) {
      const error = await failure(reply);
      expect(error).toBeInstanceOf(ImageHosterError);
      expect((error as ImageHosterError).kind).toBe(kind);
      expect((error as Error).message).not.toContain(SIGNATURE);
    }
  });

  it("refuses an answer it cannot trust: no URL, http, or another origin", async () => {
    for (const body of [{}, { url: "not a url" }, { url: "http://images.example/x.png" }, { url: "https://evil.example/x.png" }]) {
      const error = await failure(json(body));
      expect((error as ImageHosterError).kind).toBe("unavailable");
    }
  });

  it("a network error or a timeout is 'unavailable'", async () => {
    expect(((await failure(new TypeError("fetch failed"))) as ImageHosterError).kind).toBe("unavailable");
    expect(((await failure(new DOMException("timed out", "TimeoutError"))) as ImageHosterError).kind).toBe("unavailable");
  });
});
