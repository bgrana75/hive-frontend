// @vitest-environment jsdom
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { CommentNode } from "@/domain/comment/comment";
import { pendingCommentNode } from "@/domain/comment/comment-edits";
import type { ContentPreferences } from "@/domain/content/content-preference";
import { renderWithApp, testSession } from "@/test/app-providers";

import { CommentList } from "./comment-thread";

/**
 * Automated comments in a thread follow the viewer's "Hide automated comments and snaps" setting:
 * folded behind the quiet row by default (logged out, setting on, or not read yet), shown when the
 * setting is off; the row's Show / Hide still works either way. The thread data is the same for all.
 */

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn() }) }));
vi.mock("@/domain/session/session.actions", () => ({}));
vi.mock("@/domain/signing/posting.actions", () => ({ signPosting: vi.fn(), recordPosting: vi.fn() }));
vi.mock("@/domain/vote/vote.actions", () => ({ loadVoteContext: vi.fn(), saveVotePreferences: vi.fn() }));
vi.mock("@/domain/content/content.actions", () => ({ previewBody: vi.fn() }));
vi.mock("@/domain/comment/comment.actions", () => ({ loadCommentSource: vi.fn() }));
vi.mock("@/chain", async () => (await import("@/test/chain-mock")).chainMock);

const post = { author: "bob", permlink: "post" };
const node = (author: string, text: string, automated: boolean): CommentNode => ({
  ...pendingCommentNode({ author, permlink: `re-${author}`, parent: post, depth: 1, now: new Date("2026-12-22T10:00:00Z") }),
  bodyHtml: `<p>${text}</p>`,
  automated,
});
const thread = [node("carol", "A person wrote this", false), node("botty", "Beep, a bot wrote this", true)];

async function renderThread(options: { preferences?: ContentPreferences | null; loggedIn?: boolean }) {
  const fetchPreferences = vi.fn(async () => options.preferences ?? null);
  await renderWithApp(<CommentList comments={thread} reference="2026-12-22T12:00:00Z" />, {
    session: options.loggedIn === false ? null : testSession("alice"),
    postingDeps: { fetchPreferences },
  });
  return fetchPreferences;
}

describe("automated comments and the viewer's setting", () => {
  it("logged out: folded behind the row, nothing asked of the server", async () => {
    const fetchPreferences = await renderThread({ loggedIn: false });
    expect(screen.getByText("A person wrote this")).toBeTruthy();
    expect(screen.queryByText("Beep, a bot wrote this")).toBeNull();
    expect(screen.getByText("1 automated comment hidden")).toBeTruthy();
    expect(fetchPreferences).not.toHaveBeenCalled();
  });

  it("setting on (the default): folded, and Show peeks without changing the setting", async () => {
    const user = userEvent.setup();
    const fetchPreferences = await renderThread({ preferences: { hideAutomated: true, locale: null } });
    await waitFor(() => expect(fetchPreferences).toHaveBeenCalledTimes(1));
    expect(screen.queryByText("Beep, a bot wrote this")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Show" }));
    expect(screen.getByText("Beep, a bot wrote this")).toBeTruthy();
  });

  it("setting off: shown after the people, with the row to fold them", async () => {
    const user = userEvent.setup();
    await renderThread({ preferences: { hideAutomated: false, locale: null } });
    expect(await screen.findByText("Beep, a bot wrote this")).toBeTruthy();
    expect(screen.getByText("1 automated comment")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Hide" }));
    expect(screen.queryByText("Beep, a bot wrote this")).toBeNull();
  });

  it("an unreadable setting falls back to the default (folded)", async () => {
    const fetchPreferences = await renderThread({ preferences: null });
    await waitFor(() => expect(fetchPreferences).toHaveBeenCalled());
    expect(screen.queryByText("Beep, a bot wrote this")).toBeNull();
  });
});
