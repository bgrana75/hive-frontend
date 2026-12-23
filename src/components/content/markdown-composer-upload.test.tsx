// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import type { ImageUploadResult } from "@/domain/media/image-upload";
import { renderWithApp, testSession } from "@/test/app-providers";

import { MarkdownComposer } from "./markdown-composer";

/**
 * Image uploads in the one composer (posts, comments and snaps): the toolbar's file picker, paste
 * and drop; a placeholder at once, the image's markdown on success, a plain reason on failure; one
 * file after another; posting waits; logged out, the login dialog. The upload call is a stand-in.
 */

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }), usePathname: () => "/" }));
vi.mock("@/domain/content/content.actions", () => ({ previewBody: vi.fn() }));
vi.mock("@/domain/session/session.actions", () => ({}));
vi.mock("@/chain", async () => (await import("@/test/chain-mock")).chainMock);

const png = (name = "photo.png") => new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], name, { type: "image/png" });

/** An upload stand-in the test settles by hand, one call at a time. */
function controlledUpload() {
  const pending: { file: File; settle: (result: ImageUploadResult) => void }[] = [];
  const upload = vi.fn(
    (file: File) =>
      new Promise<ImageUploadResult>((resolve) => {
        pending.push({ file, settle: resolve });
      }),
  );
  return { upload, pending };
}

function Harness({ upload, initial = "", onSubmit = vi.fn() }: { upload: (file: File) => Promise<ImageUploadResult>; initial?: string; onSubmit?: () => void }) {
  const [value, setValue] = useState(initial);
  return (
    <MarkdownComposer value={value} onChange={setValue} onSubmit={onSubmit} submitLabel="Post" placeholder="Write" label="Your text" uploadImage={upload} />
  );
}

const field = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Your text", hidden: true });

describe("MarkdownComposer image uploads", () => {
  it("toolbar: picking a file puts a placeholder at once, then the image's markdown; posting waits meanwhile", async () => {
    const { upload, pending } = controlledUpload();
    const user = userEvent.setup();
    const { container } = await renderWithApp(<Harness upload={upload} initial="Hello" />, { session: testSession() });
    const picker = container.querySelector<HTMLInputElement>('[data-slot="file-picker"]')!;
    expect(picker.accept).toBe("image/jpeg,image/png,image/gif,image/webp");
    await user.upload(picker, png());
    await waitFor(() => expect(field().value).toBe("Hello\n![Uploading image 1…]()\n"));
    expect(screen.getByRole("button", { name: "Post" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByText("Uploading an image…")).toBeTruthy();
    await act(async () => pending[0].settle({ ok: true, url: "https://images.example/DQm1/image.png" }));
    expect(field().value).toBe("Hello\n![](https://images.example/DQm1/image.png)\n");
    expect(screen.getByRole("button", { name: "Post" }).hasAttribute("disabled")).toBe(false);
  });

  it("a failure removes the placeholder and says why in plain words", async () => {
    const { upload, pending } = controlledUpload();
    await renderWithApp(<Harness upload={upload} initial="Text" />, { session: testSession() });
    fireEvent.paste(field(), { clipboardData: { files: [png()], types: ["Files"] } });
    await waitFor(() => expect(field().value).toContain("Uploading image 1"));
    await act(async () => pending[0].settle({ ok: false, error: "too-large" }));
    expect(field().value).toBe("Text\n");
    expect(screen.getByRole("alert").textContent).toBe("That image is too large: the limit is 10 MB.");
  });

  it("pasted plain text is left to the browser; pasted images upload", async () => {
    const { upload } = controlledUpload();
    await renderWithApp(<Harness upload={upload} />, { session: testSession() });
    const event = fireEvent.paste(field(), { clipboardData: { files: [], types: ["text/plain"], getData: () => "https://x/y.png" } });
    expect(event).toBe(true);
    expect(upload).not.toHaveBeenCalled();
  });

  it("dropped files upload one after another, each into its own placeholder, while the writer keeps typing", async () => {
    const { upload, pending } = controlledUpload();
    await renderWithApp(<Harness upload={upload} />, { session: testSession() });
    fireEvent.drop(field(), { dataTransfer: { files: [png("a.png"), png("b.png")], types: ["Files"] } });
    await waitFor(() => expect(field().value).toBe("![Uploading image 1…]()\n![Uploading image 2…]()\n"));
    await waitFor(() => expect(upload).toHaveBeenCalledTimes(1));
    fireEvent.change(field(), { target: { value: `Intro\n${field().value}` } });
    await act(async () => pending[0].settle({ ok: true, url: "https://images.example/a.png" }));
    await waitFor(() => expect(upload).toHaveBeenCalledTimes(2));
    expect(pending[1].file.name).toBe("b.png");
    await act(async () => pending[1].settle({ ok: false, error: "rate-limited" }));
    expect(field().value).toBe("Intro\n![](https://images.example/a.png)\n");
    expect(screen.getByRole("alert").textContent).toContain("Try again in a few minutes");
  });

  it("logged out: the image tool and a paste open the login dialog and upload nothing", async () => {
    const { upload } = controlledUpload();
    const user = userEvent.setup();
    await renderWithApp(<Harness upload={upload} />, { session: null });
    await user.click(screen.getByRole("button", { name: "Upload an image" }));
    expect(await screen.findByRole("dialog")).toBeTruthy();
    expect(screen.getByText(/upload images/i)).toBeTruthy();
    fireEvent.paste(field(), { clipboardData: { files: [png()], types: ["Files"] } });
    expect(upload).not.toHaveBeenCalled();
    expect(field().value).toBe("");
  });
});
