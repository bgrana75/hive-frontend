// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ChainResult, SentTransaction } from "@/chain";
import type { CommentNode } from "@/domain/comment/comment";
import { pendingCommentNode } from "@/domain/comment/comment-edits";
import { renderWithApp, testSession } from "@/test/app-providers";

import { RootCommentComposer } from "./comment-composer";
import { CommentHeading } from "./comment-heading";
import { CommentList } from "./comment-thread";
import { CommentThreadProvider, type ThreadWritingDeps } from "./comment-thread-context";

/**
 * Writing in a thread: a reply shows at once (pending), the count goes up, a refusal takes it back
 * and keeps the text; Edit and Delete for the author's own comments, Delete disabled when the chain
 * would refuse it. Broadcast and rendering are replaced.
 */

const toast = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ toast }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn() }) }));
vi.mock("@/domain/session/session.actions", () => ({}));
vi.mock("@/domain/signing/posting.actions", () => ({ signPosting: vi.fn(), recordPosting: vi.fn() }));
vi.mock("@/domain/vote/vote.actions", () => ({ loadVoteContext: vi.fn(), saveVotePreferences: vi.fn() }));
vi.mock("@/domain/content/content.actions", () => ({ previewBody: vi.fn() }));
vi.mock("@/domain/comment/comment.actions", () => ({ loadCommentSource: vi.fn(async () => ({
    success: true,
    data: { parentAuthor: "bob", parentPermlink: "post", body: "my old text", metadata: '{"app":"ecency/3","tags":["photo"]}' },
  })) }));
vi.mock("@/chain", async () => (await import("@/test/chain-mock")).chainMock);

const post = { author: "bob", permlink: "post" };
const OK: ChainResult<SentTransaction> = { ok: true, value: { txId: "a".repeat(40), recorded: true } };
const mine = (canDelete: boolean): CommentNode => ({
  ...pendingCommentNode({ author: "alice", permlink: "re-bob-1", parent: post, depth: 1, now: new Date("2026-12-22T10:00:00Z") }),
  bodyHtml: "<p>my old text</p>",
  canDelete,
});

let send: ReturnType<typeof vi.fn>;
const deps = (): ThreadWritingDeps => ({
  send: send as unknown as ThreadWritingDeps["send"],
  render: async (body) => `<p>${body}</p>`,
  wait: async () => undefined,
});

async function renderThread(comments: CommentNode[] = []) {
  return renderWithApp(
    <CommentThreadProvider root={post} deps={deps()}>
      <RootCommentComposer post={post} />
      <CommentHeading total={comments.length} />
      <CommentList comments={comments} reference="2026-12-22T12:00:00Z" parentKey="bob/post" />
    </CommentThreadProvider>,
    { session: testSession("alice") },
  );
}

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  send = vi.fn(async () => OK);
});

describe("writing comments", () => {
  it("a reply shows at once and the count goes up; it is sent as a comment op input with a new permlink", async () => {
    const user = userEvent.setup();
    await renderThread();
    await user.click(screen.getByRole("button", { name: "Add a comment" }));
    await user.type(screen.getByRole("textbox", { name: "Your comment" }), "First!");
    await user.click(screen.getByRole("button", { name: "Reply" }));
    expect(await screen.findByText("First!")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "1 comment" })).toBeTruthy();
    await waitFor(() => expect(send).toHaveBeenCalled());
    const [sender, action, input] = send.mock.calls[0];
    expect(sender).toEqual({ account: "alice", signing: "wallet" });
    expect(action).toBe("comment");
    expect(input).toMatchObject({ mode: "create", parentAuthor: "bob", parentPermlink: "post", body: "First!", root: post });
    expect(input.permlink).toMatch(/^re-bob-[a-z0-9]+$/);
    expect(await screen.findByText("Posted, appearing shortly")).toBeTruthy();
  });

  it("a refused reply disappears and the text comes back in the draft", async () => {
    send.mockResolvedValueOnce({ ok: false, error: "rc-exhausted" });
    const user = userEvent.setup();
    await renderThread();
    await user.click(screen.getByRole("button", { name: "Add a comment" }));
    await user.type(screen.getByRole("textbox", { name: "Your comment" }), "Lost?");
    await user.click(screen.getByRole("button", { name: "Reply" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(screen.queryByText("Lost?")).toBeNull();
    expect(screen.getByRole("heading", { name: "Comments" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Add a comment" }));
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Your comment" }).value).toBe("Lost?");
  });

  it("the author edits a comment with the full new body", async () => {
    const user = userEvent.setup();
    await renderThread([mine(true)]);
    await user.click(screen.getByRole("button", { name: "Your comment's options, @alice" }));
    await user.click(await screen.findByRole("menuitem", { name: "Edit" }));
    const field = await screen.findByRole<HTMLTextAreaElement>("textbox", { name: "Edit your comment" });
    expect(field.value).toBe("my old text");
    await user.clear(field);
    await user.type(field, "my new text");
    await user.click(screen.getByRole("button", { name: "Save edit" }));
    await waitFor(() => expect(send).toHaveBeenCalledWith(expect.anything(), "comment", expect.objectContaining({ mode: "edit", permlink: "re-bob-1", body: "my new text", original: { body: "my old text", metadata: '{"app":"ecency/3","tags":["photo"]}' } })));
    expect(await screen.findByText("my new text")).toBeTruthy();
  });

  it("deletes after confirmation; Delete is disabled with the reason when the chain would refuse", async () => {
    const user = userEvent.setup();
    await renderThread([mine(true)]);
    await user.click(screen.getByRole("button", { name: "Your comment's options, @alice" }));
    await user.click(await screen.findByRole("menuitem", { name: "Delete" }));
    await user.click(within(await screen.findByRole("dialog", { name: "Delete this comment?" })).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(send).toHaveBeenCalledWith(expect.anything(), "deleteComment", { permlink: "re-bob-1", root: post }));
    await waitFor(() => expect(screen.queryByText("my old text")).toBeNull());
  });

  it("Delete is disabled with the reason when the chain would refuse", async () => {
    const user = userEvent.setup();
    await renderThread([mine(false)]);
    await user.click(screen.getByRole("button", { name: "Your comment's options, @alice" }));
    const item = await screen.findByRole("menuitem", { name: /Delete/ });
    expect(item.getAttribute("aria-disabled")).toBe("true");
    expect(within(item).getByText("Not possible once it has replies or votes, or after payout")).toBeTruthy();
  });

  it("no options on other people's comments", async () => {
    await renderThread([{ ...mine(true), author: { name: "carol", avatarUrl: "", profileUrl: "/@carol" }, key: "carol/re-bob-1" }]);
    expect(screen.queryByRole("button", { name: /options/ })).toBeNull();
  });
});
