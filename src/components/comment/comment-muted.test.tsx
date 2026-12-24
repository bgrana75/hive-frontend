// @vitest-environment jsdom
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { CommentNode } from "@/domain/comment/comment";
import { pendingCommentNode } from "@/domain/comment/comment-edits";
import type { ViewerState } from "@/domain/viewer/viewer";
import { renderWithApp, testSession } from "@/test/app-providers";

import { CommentList } from "./comment-thread";

/**
 * Comments by accounts the viewer mutes (own mutes or a followed mute list, from the viewer batch)
 * fold behind the same quiet row as automated comments; logged out nothing is asked or folded.
 */

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn() }) }));
vi.mock("@/domain/session/session.actions", () => ({}));
vi.mock("@/domain/signing/posting.actions", () => ({ signPosting: vi.fn(), recordPosting: vi.fn() }));
vi.mock("@/domain/vote/vote.actions", () => ({ loadVoteContext: vi.fn(), saveVotePreferences: vi.fn() }));
vi.mock("@/domain/content/content.actions", () => ({ previewBody: vi.fn() }));
vi.mock("@/domain/comment/comment.actions", () => ({ loadCommentSource: vi.fn() }));
vi.mock("@/chain", async () => (await import("@/test/chain-mock")).chainMock);

const post = { author: "bob", permlink: "post" };
const node = (author: string, text: string): CommentNode => ({
  ...pendingCommentNode({ author, permlink: `re-${author}`, parent: post, depth: 1, now: new Date("2026-12-22T10:00:00Z") }),
  bodyHtml: `<p>${text}</p>`,
  automated: false,
});
const thread = [node("carol", "A friendly comment"), node("phisher", "Claim your prize here")];

async function renderThread(loggedIn: boolean, focusKey: string | null = null) {
  const fetchState = vi.fn(
    async (query: { muted?: string[] }): Promise<ViewerState> => ({
      votes: null,
      follows: null,
      communities: null,
      ...(query.muted ? { muted: Object.fromEntries(query.muted.map((name) => [name, name === "phisher"])) } : {}),
    }),
  );
  await renderWithApp(<CommentList comments={thread} reference="2026-12-22T12:00:00Z" focusKey={focusKey} />, {
    session: loggedIn ? testSession("alice") : null,
    postingDeps: { fetchState },
  });
  return fetchState;
}

describe("comments by muted accounts", () => {
  it("logged in: folded behind the row, and Show / Hide works", async () => {
    const user = userEvent.setup();
    const fetchState = await renderThread(true);
    expect(await screen.findByText("1 comment from a muted account hidden")).toBeTruthy();
    expect(screen.queryByText("Claim your prize here")).toBeNull();
    expect(screen.getByText("A friendly comment")).toBeTruthy();
    expect(fetchState.mock.calls.some(([query]) => query.muted?.includes("phisher"))).toBe(true);
    await user.click(screen.getByRole("button", { name: "Show" }));
    expect(screen.getByText("Claim your prize here")).toBeTruthy();
    expect(screen.getByText("1 comment from a muted account")).toBeTruthy();
  });

  it("never folds the comment whose permalink is open", async () => {
    await renderThread(true, thread[1].key);
    await waitFor(() => expect(screen.getByText("Claim your prize here")).toBeTruthy());
    expect(screen.queryByText("1 comment from a muted account hidden")).toBeNull();
  });

  it("logged out: nothing asked, nothing folded", async () => {
    const fetchState = await renderThread(false);
    expect(screen.getByText("Claim your prize here")).toBeTruthy();
    expect(fetchState.mock.calls.some(([query]) => query.muted)).toBe(false);
  });
});
