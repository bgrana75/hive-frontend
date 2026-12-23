// @vitest-environment jsdom
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { CommentList } from "@/components/comment/comment-thread";
import { pendingCommentNode } from "@/domain/comment/comment-edits";
import { renderWithApp, testSession } from "@/test/app-providers";

import { ContentSettings } from "./content-settings";

/** Settings → Content: the switch saves at once, rolls back when the save fails, and the page follows a saved change. */

const toast = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ toast }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn() }) }));
vi.mock("@/domain/session/session.actions", () => ({}));
vi.mock("@/domain/signing/posting.actions", () => ({ signPosting: vi.fn(), recordPosting: vi.fn() }));
vi.mock("@/domain/vote/vote.actions", () => ({ loadVoteContext: vi.fn(), saveVotePreferences: vi.fn() }));
vi.mock("@/domain/content/content-preference.actions", () => ({ saveContentPreferences: vi.fn() }));
vi.mock("@/domain/content/content.actions", () => ({ previewBody: vi.fn() }));
vi.mock("@/domain/comment/comment.actions", () => ({ loadCommentSource: vi.fn() }));
vi.mock("@/chain", async () => (await import("@/test/chain-mock")).chainMock);

const bot = {
  ...pendingCommentNode({ author: "botty", permlink: "re-botty", parent: { author: "bob", permlink: "p" }, depth: 1, now: new Date("2026-12-22T10:00:00Z") }),
  bodyHtml: "<p>Beep</p>",
  automated: true,
};

describe("ContentSettings", () => {
  it("turning the switch off saves it, says so, and an open thread shows automated comments", async () => {
    const user = userEvent.setup();
    const save = vi.fn(async () => ({ success: true }));
    await renderWithApp(
      <>
        <ContentSettings initial={{ hideAutomated: true, locale: null }} actions={{ save }} />
        <CommentList comments={[bot]} reference="2026-12-22T12:00:00Z" />
      </>,
      { session: testSession("alice"), postingDeps: { fetchPreferences: async () => ({ hideAutomated: true, locale: null }) } },
    );
    const toggle = screen.getByRole("switch", { name: "Hide automated comments and snaps" });
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    expect(screen.queryByText("Beep")).toBeNull();
    await user.click(toggle);
    await waitFor(() => expect(save).toHaveBeenCalledWith({ hideAutomated: false }));
    expect(toast.success).toHaveBeenCalledWith("Automated comments and snaps are shown.", expect.anything());
    expect(await screen.findByText("Beep")).toBeTruthy();
  });

  it("a failed save puts the switch back", async () => {
    const user = userEvent.setup();
    const save = vi.fn(async () => ({ success: false }));
    await renderWithApp(<ContentSettings initial={{ hideAutomated: true, locale: null }} actions={{ save }} />, { session: testSession("alice") });
    const toggle = screen.getByRole("switch", { name: "Hide automated comments and snaps" });
    await user.click(toggle);
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(toggle.getAttribute("aria-checked")).toBe("true");
  });
});
