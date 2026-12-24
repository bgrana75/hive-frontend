// @vitest-environment jsdom
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import type { VideoInput, VideoUploadMode } from "@/domain/media/video-upload";
import { renderWithApp, testSession } from "@/test/app-providers";

import { MarkdownComposer } from "./markdown-composer";
import { useVideoUpload, type VideoUploadDeps } from "./use-video-upload";
import type { PostOutcome } from "./video-upload-client";

/**
 * Video uploads in the one composer: the Video tool (only where offered), the checks before any
 * upload, the progress row while the text stays editable, posting held until the bytes are at
 * 3Speak, an empty caption allowed then, cancel, and the login dialog when logged out. The server
 * actions, the file probe and 3Speak are stand-ins.
 */

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }), usePathname: () => "/" }));
vi.mock("@/domain/content/content.actions", () => ({ previewBody: vi.fn() }));
vi.mock("@/domain/session/session.actions", () => ({}));
vi.mock("@/domain/media/video-upload.actions", () => ({ requestVideoUpload: vi.fn(), confirmVideoUpload: vi.fn(), cancelVideoUpload: vi.fn() }));
vi.mock("@/chain", async () => (await import("@/test/chain-mock")).chainMock);

const MP4_HEAD = new Uint8Array([0, 0, 0, 0x18, ...[..."ftypmp42"].map((c) => c.charCodeAt(0))]);
const video = (name = "clip.mp4") => new File([new Uint8Array(2048)], name, { type: "video/mp4" });

/** Stand-ins: a portrait 30 s clip with a poster; 3Speak answers each chunk when the test says so. */
function fakes({ width = 1080, height = 1920 } = {}) {
  const chunkAnswers: ((outcome: PostOutcome) => void)[] = [];
  const deps: VideoUploadDeps = {
    request: vi.fn(async (mode: VideoUploadMode) => ({
      success: true as const,
      data: { token: "tok", host: "https://embed.example", asset: "abc123", embedUrl: "https://play.3speak.tv/embed?v=alice/abc123", mode, maxBytes: 1e9 },
    })),
    confirm: vi.fn(async () => ({ success: true as const, data: undefined })),
    cancel: vi.fn(async () => ({ success: true as const, data: undefined })),
    probe: vi.fn(async () => ({ head: MP4_HEAD, facts: { durationSeconds: 30, width, height }, poster: new Blob(["jpeg"], { type: "image/jpeg" }) })),
    uploadImage: vi.fn(async () => ({ ok: true as const, url: "https://images.hive.blog/p/poster.jpg" })),
    transport: {
      post: async (url, _form, signal) => {
        const path = new URL(url).pathname;
        if (path === "/upload/chunk/create") return { kind: "answer", status: 200, body: { sessionId: "s", chunkSize: 1024 * 1024, totalChunks: 1, received: [], permlink: "abc123" } };
        if (path === "/upload/chunk/finish") return { kind: "answer", status: 200, body: { success: true, permlink: "abc123" } };
        return new Promise<PostOutcome>((resolve) => {
          chunkAnswers.push(resolve);
          signal.addEventListener("abort", () => resolve({ kind: "aborted" }));
        });
      },
      sleep: async () => undefined,
      online: async () => undefined,
      weakLink: () => false,
    },
  };
  return { deps, chunkAnswers };
}

function Harness({ deps, onSubmit }: { deps: VideoUploadDeps; onSubmit: (video: VideoInput | null) => void }) {
  const [value, setValue] = useState("");
  const upload = useVideoUpload("short", deps);
  return (
    <MarkdownComposer value={value} onChange={setValue} onSubmit={() => onSubmit(upload.attachment)} submitLabel="Post" placeholder="Write" label="Your text" video={upload} />
  );
}

const videoPicker = (container: HTMLElement) => container.querySelector<HTMLInputElement>('[data-slot="file-picker"][accept^="video"]')!;
const post = () => screen.getByRole("button", { name: "Post" });

describe("MarkdownComposer video uploads", () => {
  it("offers the Video tool only where the site offers uploads", async () => {
    const { deps } = fakes();
    const { unmount } = await renderWithApp(<Harness deps={deps} onSubmit={vi.fn()} />, { session: testSession() });
    expect(screen.queryByRole("button", { name: "Upload a video" })).toBeNull();
    unmount();
    await renderWithApp(<Harness deps={deps} onSubmit={vi.fn()} />, { session: testSession(), videoUploadOffered: true });
    expect(screen.getByRole("button", { name: "Upload a video" })).toBeTruthy();
  });

  it("uploads with progress while the text stays editable; posting waits, then goes with the video and no caption", async () => {
    const { deps, chunkAnswers } = fakes();
    const onSubmit = vi.fn();
    const user = userEvent.setup();
    const { container } = await renderWithApp(<Harness deps={deps} onSubmit={onSubmit} />, { session: testSession(), videoUploadOffered: true });
    await user.upload(videoPicker(container), video());
    await waitFor(() => expect(screen.getByRole("progressbar", { name: "Video upload" })).toBeTruthy());
    expect(screen.getByText("Uploading: 0%")).toBeTruthy();
    expect(deps.request).toHaveBeenCalledWith("short");
    expect(screen.getByRole("button", { name: "Upload a video" }).getAttribute("aria-disabled")).toBe("true"); // one at a time
    await user.type(screen.getByRole("textbox", { name: "Your text" }), "Caption");
    expect(post().hasAttribute("disabled")).toBe(true);
    await user.clear(screen.getByRole("textbox", { name: "Your text" }));
    await act(async () => chunkAnswers[0]({ kind: "answer", status: 200, body: { receivedBytes: 2048 } }));
    await waitFor(() => expect(screen.getByText(/^Uploaded\./)).toBeTruthy());
    expect(deps.confirm).toHaveBeenCalledWith("abc123");
    expect(post().hasAttribute("disabled")).toBe(false);
    await user.click(post());
    expect(onSubmit).toHaveBeenCalledWith({ asset: "abc123", thumbnail: "https://images.hive.blog/p/poster.jpg", duration: 30 });
  });

  it("refuses a landscape Short before asking for a token, and holds posting until the video is removed", async () => {
    const { deps } = fakes({ width: 1920, height: 1080 });
    const user = userEvent.setup();
    const { container } = await renderWithApp(<Harness deps={deps} onSubmit={vi.fn()} />, { session: testSession(), videoUploadOffered: true });
    await user.type(screen.getByRole("textbox", { name: "Your text" }), "Text");
    await user.upload(videoPicker(container), video());
    expect(await screen.findByText("A Short must be upright (portrait). Post wide videos from Create post.")).toBeTruthy();
    expect(deps.request).not.toHaveBeenCalled();
    expect(post().hasAttribute("disabled")).toBe(true);
    await user.click(screen.getByRole("button", { name: "Remove video" }));
    expect(post().hasAttribute("disabled")).toBe(false);
  });

  it("cancel stops the upload and records it as cancelled", async () => {
    const { deps } = fakes();
    const user = userEvent.setup();
    const { container } = await renderWithApp(<Harness deps={deps} onSubmit={vi.fn()} />, { session: testSession(), videoUploadOffered: true });
    await user.upload(videoPicker(container), video());
    await waitFor(() => expect(screen.getByRole("progressbar")).toBeTruthy());
    await user.click(screen.getByRole("button", { name: "Cancel upload" }));
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(deps.cancel).toHaveBeenCalledWith("abc123");
  });

  it("logged out, the Video tool opens the login dialog", async () => {
    const { deps } = fakes();
    const user = userEvent.setup();
    await renderWithApp(<Harness deps={deps} onSubmit={vi.fn()} />, { videoUploadOffered: true });
    await user.click(screen.getByRole("button", { name: "Upload a video" }));
    expect(await screen.findByText("Log in to upload videos.")).toBeTruthy();
  });
});
