"use client";

import { useEffect, useRef, useState } from "react";

import { useRequireLogin } from "@/components/auth/use-require-login";
import type { ImageUploadResult } from "@/domain/media/image-upload";
import {
  checkVideoFacts,
  durationOf,
  precheckVideoFile,
  type VideoInput,
  type VideoUploadError,
  type VideoUploadMode,
} from "@/domain/media/video-upload";
import { cancelVideoUpload, confirmVideoUpload, requestVideoUpload } from "@/domain/media/video-upload.actions";

import { uploadImageFile } from "./image-upload-client";
import { uploadVideoInChunks, type ChunkTransportDeps, type ChunkUploadError } from "./video-upload-client";
import { probeVideo, type VideoProbe } from "./video-probe";

/** Where an upload is. One at a time per composer. */
export type VideoUploadPhase =
  | { phase: "idle" }
  /** Reading the file locally (type, length, shape, poster frame). */
  | { phase: "checking" }
  /** Bytes going to 3Speak; `acknowledged` counts only what 3Speak confirmed. */
  | { phase: "uploading"; acknowledged: number; total: number; reconnecting: boolean }
  /** All bytes at 3Speak: the post can be published (encoding goes on there). */
  | { phase: "uploaded"; asset: string; duration: number | null }
  | { phase: "failed"; error: VideoUploadError };

/** The thumbnail: the poster frame (or the writer's own picture) through OUR image upload. */
export type VideoThumbnailState = { status: "none" } | { status: "uploading" } | { status: "ready"; url: string } | { status: "failed" };

/** What the progress row shows. */
export interface VideoUploadView {
  mode: VideoUploadMode;
  state: VideoUploadPhase;
  thumbnail: VideoThumbnailState;
  /** The picked file's own name, shown on this device only (3Speak gets a generic one). */
  fileName: string | null;
}

export interface VideoUploadControl extends VideoUploadView {
  /** Checks and uploads `file` (logged out: the login dialog first). Ignored while another is in progress. */
  pick: (file: File) => void;
  cancel: () => void;
  /** After a failure: the same file again, with a new token. */
  retry: () => void;
  /** Takes the video off the post (an unpublished upload is recorded as cancelled). */
  remove: () => void;
  /** The writer's own picture as the thumbnail. */
  changeThumbnail: (file: File) => void;
  /** Runs `run` when logged in; logged out, opens the login dialog (the toolbar's file picker). */
  whenLoggedIn: (run: () => void) => void;
  /** After the post was sent: forget the upload without cancelling it. */
  reset: () => void;
  /** The action input's `video` once the bytes are uploaded and the thumbnail settled; else null. */
  attachment: VideoInput | null;
  /** Checking, uploading, or the thumbnail still uploading: posting waits. */
  busy: boolean;
}

/** What the hook talks to; tests and /dev/ui pass stand-ins. */
export interface VideoUploadDeps {
  request: typeof requestVideoUpload;
  confirm: typeof confirmVideoUpload;
  cancel: typeof cancelVideoUpload;
  probe: (file: File) => Promise<VideoProbe>;
  uploadImage: (file: File) => Promise<ImageUploadResult>;
  transport?: ChunkTransportDeps;
}

const DEFAULT_DEPS: VideoUploadDeps = {
  request: requestVideoUpload,
  confirm: confirmVideoUpload,
  cancel: cancelVideoUpload,
  probe: probeVideo,
  uploadImage: uploadImageFile,
};

const TRANSPORT_ERRORS: Record<Exclude<ChunkUploadError, "cancelled">, VideoUploadError> = { expired: "expired", unavailable: "unavailable", failed: "failed" };
const SERVER_ERRORS: readonly VideoUploadError[] = ["not-logged-in", "upload-off", "rate-limited", "unavailable", "failed"];
const serverError = (error: string): VideoUploadError => (SERVER_ERRORS as readonly string[]).includes(error) ? (error as VideoUploadError) : "failed";

/** The name 3Speak stores: generic, with the file's own extension when it looks like one. */
export function genericVideoName(fileName: string): string {
  const extension = /\.([a-z0-9]{2,5})$/i.exec(fileName)?.[1]?.toLowerCase();
  return `video.${extension ?? "mp4"}`;
}

const CONFIRM_ATTEMPTS = 3;
const CONFIRM_PAUSE_MS = 2_000;

/**
 * One composer's video upload (a Short in the snap composer, a long video in Create post): checks the
 * file locally, captures a poster frame and sends it through our image upload as the thumbnail, gets
 * a single-use token from our server, sends the bytes straight to 3Speak (`uploadVideoInChunks`) and
 * tells our server when they are there. The text can be edited all along; posting waits while busy.
 */
export function useVideoUpload(mode: VideoUploadMode, deps: VideoUploadDeps = DEFAULT_DEPS): VideoUploadControl {
  const requireLogin = useRequireLogin();
  const [state, setState] = useState<VideoUploadPhase>({ phase: "idle" });
  const [thumbnail, setThumbnail] = useState<VideoThumbnailState>({ status: "none" });
  const [fileName, setFileName] = useState<string | null>(null);
  const run = useRef(0);
  const file = useRef<File | null>(null);
  const asset = useRef<string | null>(null);
  const duration = useRef<number | null>(null);
  const abort = useRef<AbortController | null>(null);
  const thumbnailRun = useRef(0);

  // Leaving the page stops a running upload.
  useEffect(() => () => abort.current?.abort(), []);

  const uploadThumbnail = (image: Blob | File) => {
    const id = ++thumbnailRun.current;
    setThumbnail({ status: "uploading" });
    const named = image instanceof File ? image : new File([image], "poster.jpg", { type: "image/jpeg" });
    void deps.uploadImage(named).then((result) => {
      if (id !== thumbnailRun.current) return;
      setThumbnail(result.ok ? { status: "ready", url: result.url } : { status: "failed" });
    });
  };

  const forgetAsset = () => {
    const previous = asset.current;
    asset.current = null;
    if (previous) void deps.cancel(previous).catch(() => undefined);
  };

  const start = async (picked: File, withPoster: boolean) => {
    const id = ++run.current;
    const live = () => id === run.current;
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    file.current = picked;
    setFileName(picked.name);
    setState({ phase: "checking" });

    const probe = await deps.probe(picked).catch((): VideoProbe => ({ head: new Uint8Array(), facts: null, poster: null }));
    if (!live()) return;
    const problem = precheckVideoFile(picked.size, probe.head, mode) ?? checkVideoFacts(probe.facts, mode);
    if (problem) return setState({ phase: "failed", error: problem });
    duration.current = durationOf(probe.facts);
    if (withPoster && probe.poster) uploadThumbnail(probe.poster);

    const issued = await deps.request(mode).catch(() => ({ success: false as const, error: "unavailable" }));
    if (!live()) return;
    if (!issued.success) return setState({ phase: "failed", error: serverError(issued.error) });
    asset.current = issued.data.asset;
    setState({ phase: "uploading", acknowledged: 0, total: picked.size, reconnecting: false });

    const sent = await uploadVideoInChunks(
      {
        file: picked,
        host: issued.data.host,
        token: issued.data.token,
        asset: issued.data.asset,
        fileName: genericVideoName(picked.name),
        durationSeconds: duration.current,
        signal: controller.signal,
        onProgress: ({ acknowledged, total, reconnecting }) => live() && setState({ phase: "uploading", acknowledged, total, reconnecting }),
      },
      deps.transport,
    );
    if (!live()) return;
    if (!sent.ok) {
      if (sent.error === "cancelled") return;
      forgetAsset();
      return setState({ phase: "failed", error: TRANSPORT_ERRORS[sent.error] });
    }
    for (let attempt = 1; ; attempt += 1) {
      const confirmed = await deps.confirm(issued.data.asset).catch(() => ({ success: false as const, error: "unavailable" }));
      if (!live()) return;
      if (confirmed.success) return setState({ phase: "uploaded", asset: issued.data.asset, duration: duration.current });
      if (attempt >= CONFIRM_ATTEMPTS || confirmed.error !== "unavailable") return setState({ phase: "failed", error: serverError(confirmed.error) });
      await new Promise((resolve) => setTimeout(resolve, CONFIRM_PAUSE_MS));
    }
  };

  const clear = () => {
    run.current += 1;
    thumbnailRun.current += 1;
    abort.current?.abort();
    abort.current = null;
    file.current = null;
    duration.current = null;
    setState({ phase: "idle" });
    setThumbnail({ status: "none" });
    setFileName(null);
  };

  const busy = state.phase === "checking" || state.phase === "uploading" || thumbnail.status === "uploading";
  const attachment: VideoInput | null =
    state.phase === "uploaded" && thumbnail.status !== "uploading"
      ? { asset: state.asset, thumbnail: thumbnail.status === "ready" ? thumbnail.url : null, duration: state.duration }
      : null;

  return {
    mode,
    state,
    thumbnail,
    fileName,
    busy,
    attachment,
    pick: (picked) => {
      if (state.phase !== "idle" && state.phase !== "failed") return;
      requireLogin("uploadVideo", () => void start(picked, true))();
    },
    cancel: () => {
      forgetAsset();
      clear();
    },
    retry: () => {
      if (!file.current) return;
      forgetAsset();
      void start(file.current, thumbnail.status !== "ready");
    },
    remove: () => {
      forgetAsset();
      clear();
    },
    changeThumbnail: (image) => requireLogin("uploadVideo", () => uploadThumbnail(image))(),
    whenLoggedIn: (action) => requireLogin("uploadVideo", () => action())(),
    reset: () => {
      asset.current = null;
      clear();
    },
  };
}
