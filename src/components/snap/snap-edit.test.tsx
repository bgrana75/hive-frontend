// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ChainResult, SentTransaction } from "@/chain";
import { pendingSnapSummary, SNAP_MAX_LENGTH, type SnapDetail as SnapDetailDto } from "@/domain/snap/snap";
import { renderWithApp, testSession } from "@/test/app-providers";

import { SnapDetail } from "./snap-detail";

/**
 * Editing one's own snap on its page: Edit before Delete in the one "more" menu, the editor in
 * place with the text fresh from the chain, the snap length rule, Save sending the `comment` edit
 * (same parent and permlink, the original for its metadata), the new text and "edited" at once,
 * rolled back on failure; Cancel. Broadcast and rendering are replaced.
 */

const toast = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }));
const submit = vi.hoisted(() => vi.fn());
const preview = vi.hoisted(() => vi.fn());
vi.mock("@/components/ui/toast", () => ({ toast }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn() }) }));
vi.mock("@/domain/session/session.actions", () => ({}));
vi.mock("@/domain/signing/posting.actions", () => ({ signPosting: vi.fn(), recordPosting: vi.fn() }));
vi.mock("@/domain/vote/vote.actions", () => ({ loadVoteContext: vi.fn(), saveVotePreferences: vi.fn() }));
vi.mock("@/domain/content/content.actions", () => ({ previewBody: preview, checkDeletion: vi.fn() }));
vi.mock("@/domain/signing/posting.chain", async (importOriginal) => ({ ...(await importOriginal<object>()), submitPostingAction: submit }));
vi.mock("@/chain", async () => (await import("@/test/chain-mock")).chainMock);

const SOURCE = {
  parentAuthor: "peak.snaps",
  parentPermlink: "snap-container-1",
  body: "Old words #photo",
  metadata: JSON.stringify({ app: "peakd/1", tags: ["hive-163772", "photo"] }),
};
vi.mock("@/domain/comment/comment.actions", () => ({ loadCommentSource: vi.fn(async () => ({ success: true, data: SOURCE })) }));

const asOf = "2026-12-31T10:00:00.000Z";
const snap = (author = "alice"): SnapDetailDto => ({
  ...pendingSnapSummary({ author, permlink: "snap-x1", container: "peak.snaps", bodyHtml: "<p>Old words</p>" }, new Date(asOf)),
  visibility: { hidden: false, reasons: [] },
  editedAt: null,
  excerpt: "Old words",
  asOf,
});
const OK: ChainResult<SentTransaction> = { ok: true, value: { txId: "a".repeat(40), recorded: true } };

const renderSnap = (author = "alice") => renderWithApp(<SnapDetail snap={snap(author)} repliesId="replies" />, { session: testSession("alice") });

async function openEditor() {
  const user = userEvent.setup();
  await renderSnap();
  await user.click(screen.getByRole("button", { name: "Your snap's options" }));
  const items = await screen.findAllByRole("menuitem");
  expect(items.map((item) => item.textContent)).toEqual(["Edit", "Delete"]);
  await user.click(items[0]);
  const field = await screen.findByRole<HTMLTextAreaElement>("textbox", { name: "Edit your snap" });
  return { user, field };
}

beforeEach(() => {
  window.localStorage.clear();
  submit.mockReset();
  submit.mockResolvedValue(OK);
  preview.mockReset();
  preview.mockImplementation(async (body: string) => ({ success: true, data: { html: `<p>${body}</p>` } }));
  toast.error.mockClear();
});

describe("editing a snap on its page", () => {
  it("offers no menu on someone else's snap", async () => {
    await renderSnap("bob");
    expect(screen.queryByRole("button", { name: "Your snap's options" })).toBeNull();
  });

  it("opens the editor in place with the current text, saves the edit as a comment edit and shows it at once", async () => {
    const { user, field } = await openEditor();
    expect(field.value).toBe("Old words #photo");
    await user.clear(field);
    await user.type(field, "New words #travel");
    await user.click(screen.getByRole("button", { name: "Save edit" }));
    await waitFor(() =>
      expect(submit).toHaveBeenCalledWith(expect.anything(), "comment", {
        mode: "edit",
        parentAuthor: "peak.snaps",
        parentPermlink: "snap-container-1",
        permlink: "snap-x1",
        body: "New words #travel",
        root: { author: "alice", permlink: "snap-x1" },
        original: { body: SOURCE.body, metadata: SOURCE.metadata },
      }),
    );
    const card = screen.getByRole("article");
    expect(await within(card).findByText("New words #travel")).toBeTruthy();
    expect(within(card).getByText("edited")).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "Edit your snap" })).toBeNull();
  });

  it("keeps the snap length rule: Save is refused past the limit", async () => {
    const { user, field } = await openEditor();
    await user.clear(field);
    await user.click(field);
    await user.paste("x".repeat(SNAP_MAX_LENGTH + 1));
    expect(screen.getByText(/Too long: at most 280 characters/)).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Save edit" }).disabled).toBe(true);
    expect(submit).not.toHaveBeenCalled();
  });

  it("Cancel closes the editor and leaves the snap as it was", async () => {
    const { user } = await openEditor();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("textbox", { name: "Edit your snap" })).toBeNull();
    expect(screen.getByText("Old words")).toBeTruthy();
    expect(submit).not.toHaveBeenCalled();
  });

  it("a refusal takes the edit back and reopens the editor with the text", async () => {
    submit.mockResolvedValue({ ok: false, error: "failed" });
    const { user, field } = await openEditor();
    await user.clear(field);
    await user.type(field, "Refused words");
    await user.click(screen.getByRole("button", { name: "Save edit" }));
    const again = await screen.findByRole<HTMLTextAreaElement>("textbox", { name: "Edit your snap" });
    expect(again.value).toBe("Refused words");
    expect(screen.queryByText("edited")).toBeNull();
    expect(toast.error).toHaveBeenCalled();
  });
});
