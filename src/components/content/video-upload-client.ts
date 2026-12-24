import { z } from "zod";

import { chunkSizeFor } from "@/domain/media/video-upload";

/**
 * The browser's video transport to 3Speak (docs/AUTH.md §9 "Video uploads"): 3Speak's chunked
 * upload (the guide, §5c), the ONE transport, written with plain XHR (no new dependency).
 *
 * Why this and not TUS: every request is a plain multipart POST with no custom header, so there is no
 * CORS preflight and nothing a carrier or WebView can drop (some silently drop PATCH, which TUS
 * needs; the guide's answer is to detect that and fall back to this path anyway, so one path is
 * simpler and as resumable). Chunks are addressed by index and re-sending one is an idempotent
 * success, so a lost acknowledgement costs one chunk; `/status` says which chunks landed.
 *
 * Progress counts only bytes the server acknowledged. Each chunk has a byte watchdog (no upload
 * progress for 45 s: abort and retry; a slow but moving chunk is never killed) and a hard timeout
 * just under nginx's 300 s. Failed chunks are retried with a growing delay, after asking `/status`
 * (the chunk may have landed); while the browser is offline the upload waits without spending
 * attempts. A `404` means the session is gone (3Speak reaps it after 2 h idle): the upload needs a
 * new token. Cancel aborts at once. Never throws.
 */

/** The session's chunked endpoints on the one host that opened it. */
const PATH = { create: "/upload/chunk/create", chunk: "/upload/chunk", status: "/upload/chunk/status", finish: "/upload/chunk/finish" } as const;

export const STALL_MS = 45_000;
export const CHUNK_TIMEOUT_MS = 280_000;
/** Waits before attempts 2, 3, … of one request. */
export const RETRY_DELAYS_MS = [1_000, 2_000, 5_000, 10_000, 20_000, 30_000, 60_000, 60_000];

export type ChunkUploadError =
  /** The token was refused, used or expired, or the session is gone: a new token is needed. */
  | "expired"
  /** Retries ran out: the network or 3Speak is down. */
  | "unavailable"
  /** 3Speak answered something we cannot use (another asset, a broken answer). */
  | "failed"
  | "cancelled";

export type ChunkUploadResult = { ok: true } | { ok: false; error: ChunkUploadError };

export interface ChunkUploadProgress {
  /** Bytes 3Speak acknowledged. */
  acknowledged: number;
  total: number;
  /** A retry is under way (the connection dropped or stalled). */
  reconnecting: boolean;
}

/** One POST's answer, or why there was none. */
export type PostOutcome = { kind: "answer"; status: number; body: unknown } | { kind: "network" } | { kind: "stalled" } | { kind: "aborted" };

/** What the transport needs from the browser; tests and /dev/ui pass stand-ins. */
export interface ChunkTransportDeps {
  /** Sends a multipart form; "stalled" when no byte moved for STALL_MS or it ran past CHUNK_TIMEOUT_MS. */
  post: (url: string, form: FormData, signal: AbortSignal) => Promise<PostOutcome>;
  sleep: (ms: number, signal: AbortSignal) => Promise<void>;
  /** Resolves once the browser is online (at once when it is). */
  online: (signal: AbortSignal) => Promise<void>;
  weakLink: () => boolean;
}

const createSchema = z.object({
  sessionId: z.string().min(1),
  chunkSize: z.number().int().positive(),
  totalChunks: z.number().int().positive(),
  received: z.array(z.number().int()).default([]),
  permlink: z.string(),
});
const chunkSchema = z.object({ receivedBytes: z.number().int().nonnegative().optional() });
const statusSchema = z.object({ received: z.array(z.number().int()), receivedBytes: z.number().int().nonnegative().optional(), finished: z.boolean().optional() });
const finishSchema = z.object({ success: z.literal(true), permlink: z.string() });

export interface ChunkUpload {
  file: Blob;
  /** The upload host the token was minted on. */
  host: string;
  token: string;
  /** The asset the token names: 3Speak's answers must name the same one. */
  asset: string;
  /** Sent to 3Speak as a generic name (never the user's own file name) with the file's extension. */
  fileName: string;
  durationSeconds: number | null;
  signal: AbortSignal;
  onProgress: (progress: ChunkUploadProgress) => void;
}

const formOf = (fields: Record<string, string | Blob>) => {
  const form = new FormData();
  // Metadata before the file: the server authenticates early (the guide, §5b).
  for (const [key, value] of Object.entries(fields)) form.append(key, value);
  return form;
};

export async function uploadVideoInChunks(upload: ChunkUpload, deps: ChunkTransportDeps = BROWSER_TRANSPORT): Promise<ChunkUploadResult> {
  const { file, host, signal } = upload;
  const url = (path: string) => new URL(path, host).toString();
  const total = file.size;
  let acknowledged = 0;
  const report = (reconnecting: boolean) => upload.onProgress({ acknowledged: Math.min(acknowledged, total), total, reconnecting });

  type Step<T> = { ok: true; value: T } | { ok: false; error: ChunkUploadError };

  /**
   * One request, retried while it fails for transient reasons (no answer, a stall, 408, 429, 5xx).
   * `accept` reads a 2xx answer (null: unusable). `beforeRetry` runs after each wait and may say the
   * request is no longer needed (`"landed"`: the chunk arrived, its answer was lost) or end the upload.
   */
  async function request<T>(
    path: string,
    fields: () => Record<string, string | Blob>,
    accept: (body: unknown) => T | null,
    beforeRetry?: () => Promise<"landed" | ChunkUploadError | null>,
  ): Promise<Step<T | "landed">> {
    for (let attempt = 0; ; attempt += 1) {
      if (signal.aborted) return { ok: false, error: "cancelled" };
      await deps.online(signal);
      const outcome = await deps.post(url(path), formOf(fields()), signal);
      if (outcome.kind === "aborted" || signal.aborted) return { ok: false, error: "cancelled" };
      if (outcome.kind === "answer") {
        if (outcome.status >= 200 && outcome.status < 300) {
          const value = accept(outcome.body);
          return value === null ? { ok: false, error: "failed" } : { ok: true, value };
        }
        // The token was refused or spent, or the session is gone: only a new token helps.
        if (outcome.status === 404 || outcome.status === 401 || outcome.status === 403) return { ok: false, error: "expired" };
        if (outcome.status < 500 && outcome.status !== 408 && outcome.status !== 429) return { ok: false, error: "failed" };
      }
      if (attempt >= RETRY_DELAYS_MS.length) return { ok: false, error: "unavailable" };
      report(true);
      await deps.sleep(RETRY_DELAYS_MS[attempt], signal);
      const verdict = beforeRetry ? await beforeRetry() : null;
      if (verdict === "landed") return { ok: true, value: "landed" };
      if (verdict !== null) return { ok: false, error: verdict };
    }
  }

  const chunkSize = chunkSizeFor(total, deps.weakLink());
  const created = await request(
    PATH.create,
    () => ({
      token: upload.token,
      filename: upload.fileName,
      ...(upload.durationSeconds !== null ? { duration: String(upload.durationSeconds) } : {}),
      size: String(total),
      chunkSize: String(chunkSize),
    }),
    (body) => {
      const parsed = createSchema.safeParse(body);
      return parsed.success && parsed.data.permlink === upload.asset ? parsed.data : null;
    },
  );
  // A lost answer to `create` after 3Speak consumed the token comes back as 403 "already used" on
  // the retry: the token is spent, so the upload needs a new one ("expired").
  if (!created.ok) return created;
  if (created.value === "landed") return { ok: false, error: "failed" };
  const session = created.value;
  const size = session.chunkSize;
  const bytesOf = (index: number) => Math.min(size, total - index * size);
  const done = new Set(session.received);
  const sumDone = () => [...done].reduce((sum, index) => sum + bytesOf(index), 0);
  acknowledged = sumDone();
  report(false);

  /** `/status`: which chunks landed (asked after a failed chunk, before sending it again). */
  const landed = (index: number) => async (): Promise<"landed" | ChunkUploadError | null> => {
    const status = await request(PATH.status, () => ({ sessionId: session.sessionId }), (body) => statusSchema.safeParse(body).data ?? null);
    if (!status.ok) return status.error;
    if (status.value === "landed") return null;
    for (const received of status.value.received) done.add(received);
    acknowledged = status.value.receivedBytes ?? sumDone();
    return done.has(index) ? "landed" : null;
  };

  for (let index = 0; index < session.totalChunks; index += 1) {
    if (done.has(index)) continue;
    const chunk = file.slice(index * size, index * size + bytesOf(index));
    const sent = await request(PATH.chunk, () => ({ sessionId: session.sessionId, index: String(index), chunk }), (body) => chunkSchema.safeParse(body).data ?? {}, landed(index));
    if (!sent.ok) return sent;
    done.add(index);
    acknowledged = (sent.value !== "landed" ? sent.value.receivedBytes : undefined) ?? sumDone();
    report(false);
  }

  const finished = await request(PATH.finish, () => ({ sessionId: session.sessionId }), (body) => {
    const parsed = finishSchema.safeParse(body);
    return parsed.success && parsed.data.permlink === upload.asset ? true : null;
  });
  if (!finished.ok) return finished;
  acknowledged = total;
  report(false);
  return { ok: true };
}

// ---------------------------------------------------------------------------------------------
// The browser's own transport

interface NetworkInformation {
  effectiveType?: string;
  downlink?: number;
  rtt?: number;
  saveData?: boolean;
}

/**
 * A weak link, as 3Speak's client decides it: 2G/3G, under 3 Mbit/s, over 400 ms round trips,
 * data saver on, or no Network Information API at all (Firefox and Safari: unknown counts as weak).
 */
export function isWeakLink(connection: NetworkInformation | undefined): boolean {
  if (!connection) return true;
  const { effectiveType, downlink, rtt, saveData } = connection;
  return saveData === true || effectiveType === "2g" || effectiveType === "slow-2g" || effectiveType === "3g" || (downlink !== undefined && downlink < 3) || (rtt !== undefined && rtt > 400);
}

/** One multipart POST with XHR: upload progress feeds the byte watchdog; a hard timeout under nginx's 300 s. */
function postWithXhr(url: string, form: FormData, signal: AbortSignal): Promise<PostOutcome> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    let settled = false;
    let watchdog: ReturnType<typeof setTimeout> | undefined;
    const finish = (outcome: PostOutcome) => {
      if (settled) return;
      settled = true;
      clearTimeout(watchdog);
      signal.removeEventListener("abort", onAbort);
      resolve(outcome);
    };
    const arm = () => {
      clearTimeout(watchdog);
      watchdog = setTimeout(() => {
        xhr.abort();
        finish({ kind: "stalled" });
      }, STALL_MS);
    };
    const onAbort = () => {
      xhr.abort();
      finish({ kind: "aborted" });
    };
    xhr.open("POST", url);
    xhr.timeout = CHUNK_TIMEOUT_MS;
    xhr.responseType = "text";
    xhr.upload.onprogress = arm;
    xhr.onload = () => {
      let body: unknown = null;
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        body = null;
      }
      finish({ kind: "answer", status: xhr.status, body });
    };
    xhr.onerror = () => finish({ kind: "network" });
    xhr.ontimeout = () => finish({ kind: "stalled" });
    signal.addEventListener("abort", onAbort);
    arm();
    xhr.send(form);
  });
}

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    }
    signal.addEventListener("abort", done);
  });

const online = (signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (navigator.onLine || signal.aborted) return resolve();
    const done = () => {
      window.removeEventListener("online", done);
      signal.removeEventListener("abort", done);
      resolve();
    };
    window.addEventListener("online", done);
    signal.addEventListener("abort", done);
  });

export const BROWSER_TRANSPORT: ChunkTransportDeps = {
  post: postWithXhr,
  sleep,
  online,
  weakLink: () => isWeakLink((navigator as Navigator & { connection?: NetworkInformation }).connection),
};
