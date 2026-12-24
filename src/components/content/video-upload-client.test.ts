import { describe, expect, it } from "vitest";

import { isWeakLink, RETRY_DELAYS_MS, uploadVideoInChunks, type ChunkTransportDeps, type ChunkUploadProgress, type PostOutcome } from "./video-upload-client";

/**
 * The chunked transport against a scripted 3Speak: each POST is answered by `server`, which sees the
 * path and the form. No network, no timers (sleep resolves at once and is recorded).
 */

const KB = 1024;
const answer = (status: number, body: unknown = {}): PostOutcome => ({ kind: "answer", status, body });
type Handler = (path: string, form: FormData) => PostOutcome | Promise<PostOutcome>;

function harness(server: Handler, { weak = false } = {}) {
  const calls: { path: string; fields: Record<string, string> }[] = [];
  const sleeps: number[] = [];
  const deps: ChunkTransportDeps = {
    post: async (url, form, signal) => {
      if (signal.aborted) return { kind: "aborted" };
      const path = new URL(url).pathname;
      const fields: Record<string, string> = {};
      form.forEach((value, key) => (fields[key] = typeof value === "string" ? value : `<${(value as Blob).size} bytes>`));
      calls.push({ path, fields });
      return server(path, form);
    },
    sleep: async (ms) => void sleeps.push(ms),
    online: async () => undefined,
    weakLink: () => weak,
  };
  return { deps, calls, sleeps };
}

const upload = (size: number, onProgress: (progress: ChunkUploadProgress) => void = () => undefined, signal = new AbortController().signal) => ({
  file: new Blob([new Uint8Array(size)]),
  host: "https://embed.example",
  token: "tok",
  asset: "abc123",
  fileName: "video.mp4",
  durationSeconds: 42,
  signal,
  onProgress,
});

/** A well-behaved 3Speak with chunk size `chunk`; `received` grows with each chunk it accepts. */
function honest(size: number, chunk: number) {
  const received = new Set<number>();
  const total = Math.ceil(size / chunk);
  const handler: Handler = (path, form) => {
    if (path === "/upload/chunk/create") return answer(200, { sessionId: "s1", chunkSize: chunk, totalChunks: total, received: [...received], permlink: "abc123" });
    if (path === "/upload/chunk") {
      received.add(Number(form.get("index")));
      return answer(200, { receivedBytes: [...received].reduce((sum, index) => sum + Math.min(chunk, size - index * chunk), 0), complete: received.size === total });
    }
    if (path === "/upload/chunk/status") return answer(200, { received: [...received], receivedBytes: received.size * chunk });
    if (path === "/upload/chunk/finish") return answer(200, { success: true, permlink: "abc123" });
    return answer(404);
  };
  return { handler, received };
}

describe("uploadVideoInChunks", () => {
  it("creates a session, sends every chunk once in order, finishes, and reports only acknowledged bytes", async () => {
    const size = 2.5 * 1024 * KB;
    const { handler } = honest(size, 1024 * KB);
    const { deps, calls } = harness(handler);
    const progress: number[] = [];
    expect(await uploadVideoInChunks(upload(size, (p) => progress.push(p.acknowledged)), deps)).toEqual({ ok: true });
    expect(calls.map(({ path, fields }) => (path === "/upload/chunk" ? `chunk ${fields.index}` : path))).toEqual(["/upload/chunk/create", "chunk 0", "chunk 1", "chunk 2", "/upload/chunk/finish"]);
    expect(calls[0].fields).toEqual({ token: "tok", filename: "video.mp4", duration: "42", size: String(size), chunkSize: String(1024 * KB) });
    expect(progress).toEqual([0, 1024 * KB, 2048 * KB, size, size]);
  });

  it("asks for 512 KB chunks on a weak link", async () => {
    const { handler } = honest(100, 512 * KB);
    const { deps, calls } = harness(handler, { weak: true });
    await uploadVideoInChunks(upload(100), deps);
    expect(calls[0].fields.chunkSize).toBe(String(512 * KB));
  });

  it("after a dropped chunk asks /status and does not resend a chunk that landed", async () => {
    const size = 2 * 1024 * KB;
    const { handler, received } = honest(size, 1024 * KB);
    let dropped = false;
    const { deps, calls, sleeps } = harness((path, form) => {
      if (path === "/upload/chunk" && form.get("index") === "1" && !dropped) {
        dropped = true;
        received.add(1); // it landed; the answer was lost
        return { kind: "network" };
      }
      return handler(path, form);
    });
    const progress: ChunkUploadProgress[] = [];
    expect(await uploadVideoInChunks(upload(size, (p) => progress.push(p)), deps)).toEqual({ ok: true });
    expect(calls.filter(({ path, fields }) => path === "/upload/chunk" && fields.index === "1")).toHaveLength(1);
    expect(calls.map(({ path }) => path)).toContain("/upload/chunk/status");
    expect(sleeps).toEqual([RETRY_DELAYS_MS[0]]);
    expect(progress.some((p) => p.reconnecting)).toBe(true);
  });

  it("resends a stalled chunk that did not land, with growing waits", async () => {
    const size = 1024 * KB;
    const { handler } = honest(size, 1024 * KB);
    let stalls = 2;
    const { deps, sleeps } = harness((path, form) => (path === "/upload/chunk" && stalls-- > 0 ? { kind: "stalled" } : handler(path, form)));
    expect(await uploadVideoInChunks(upload(size), deps)).toEqual({ ok: true });
    expect(sleeps).toEqual([RETRY_DELAYS_MS[0], RETRY_DELAYS_MS[1]]);
  });

  it("gives up as unavailable when retries run out", async () => {
    const { handler } = honest(100, 1024 * KB);
    const { deps } = harness((path, form) => (path === "/upload/chunk" ? answer(503) : handler(path, form)));
    expect(await uploadVideoInChunks(upload(100), deps)).toEqual({ ok: false, error: "unavailable" });
  });

  it("needs a new token when the session is gone (404) or the token is spent (403)", async () => {
    const { handler } = honest(100, 1024 * KB);
    expect(await uploadVideoInChunks(upload(100), harness((path, form) => (path === "/upload/chunk" ? answer(404) : handler(path, form))).deps)).toEqual({ ok: false, error: "expired" });
    expect(await uploadVideoInChunks(upload(100), harness(() => answer(403, { error: "Token already used" })).deps)).toEqual({ ok: false, error: "expired" });
  });

  it("distrusts a session or finish for another asset", async () => {
    const { handler } = honest(100, 1024 * KB);
    const other = harness((path, form) => (path === "/upload/chunk/create" ? answer(200, { sessionId: "s", chunkSize: 1024 * KB, totalChunks: 1, permlink: "zzz" }) : handler(path, form)));
    expect(await uploadVideoInChunks(upload(100), other.deps)).toEqual({ ok: false, error: "failed" });
    const finish = harness((path, form) => (path === "/upload/chunk/finish" ? answer(200, { success: true, permlink: "zzz" }) : handler(path, form)));
    expect(await uploadVideoInChunks(upload(100), finish.deps)).toEqual({ ok: false, error: "failed" });
  });

  it("stops at once when cancelled", async () => {
    const controller = new AbortController();
    const { handler } = honest(3 * 1024 * KB, 1024 * KB);
    const { deps, calls } = harness((path, form) => {
      if (path === "/upload/chunk") controller.abort();
      return handler(path, form);
    });
    expect(await uploadVideoInChunks(upload(3 * 1024 * KB, () => undefined, controller.signal), deps)).toEqual({ ok: false, error: "cancelled" });
    expect(calls.filter(({ path }) => path === "/upload/chunk")).toHaveLength(1);
  });

  it("resumes from the chunks a re-created session already has", async () => {
    const size = 3 * 1024 * KB;
    const { handler, received } = honest(size, 1024 * KB);
    received.add(0);
    received.add(1);
    const { deps, calls } = harness(handler);
    expect(await uploadVideoInChunks(upload(size), deps)).toEqual({ ok: true });
    expect(calls.filter(({ path }) => path === "/upload/chunk").map(({ fields }) => fields.index)).toEqual(["2"]);
  });
});

describe("isWeakLink", () => {
  it("treats slow, data-saving and unknown connections as weak", () => {
    expect(isWeakLink(undefined)).toBe(true);
    expect(isWeakLink({ effectiveType: "3g" })).toBe(true);
    expect(isWeakLink({ effectiveType: "4g", downlink: 2 })).toBe(true);
    expect(isWeakLink({ effectiveType: "4g", rtt: 500 })).toBe(true);
    expect(isWeakLink({ effectiveType: "4g", saveData: true })).toBe(true);
    expect(isWeakLink({ effectiveType: "4g", downlink: 10, rtt: 50 })).toBe(false);
  });
});

