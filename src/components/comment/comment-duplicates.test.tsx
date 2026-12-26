// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ChainResult, SentTransaction } from "@/chain";
import type { CommentNode, CommentPage } from "@/domain/comment/comment";
import { pendingCommentNode } from "@/domain/comment/comment-edits";
import { contentKey } from "@/domain/content/content";
import { renderWithApp, testSession } from "@/test/app-providers";

import { RootCommentComposer } from "./comment-composer";
import { CommentThreadProvider, type ThreadWritingDeps } from "./comment-thread-context";
import { CommentThreadView } from "./comment-thread-view";

/**
 * A new reply shows exactly once, where it belongs: a top-level comment on the post, replies at
 * depth 1 and 2 on the post's page, and a reply on a comment's own page (where the one thread is
 * the comment itself, hanging from its parent). The owner saw a reply to a comment twice: under
 * the comment and again at the top (2026-12-25).
 */

vi.mock("@/components/ui/toast", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn() }) }));
vi.mock("@/domain/session/session.actions", () => ({}));
vi.mock("@/domain/signing/posting.actions", () => ({ signPosting: vi.fn(), recordPosting: vi.fn() }));
vi.mock("@/domain/vote/vote.actions", () => ({ loadVoteContext: vi.fn(), saveVotePreferences: vi.fn() }));
vi.mock("@/domain/content/content.actions", () => ({ previewBody: vi.fn() }));
vi.mock("@/domain/comment/comment.actions", () => ({ loadCommentSource: vi.fn(), loadMoreComments: vi.fn() }));
vi.mock("@/chain", async () => (await import("@/test/chain-mock")).chainMock);

type Ref = { author: string; permlink: string };
const post: Ref = { author: "bob", permlink: "post" };
const OK: ChainResult<SentTransaction> = { ok: true, value: { txId: "a".repeat(40), recorded: true } };
const node = (author: string, permlink: string, parent: Ref, depth: number, children: CommentNode[] = []): CommentNode => ({
  ...pendingCommentNode({ author, permlink, parent, depth, now: new Date("2026-12-22T10:00:00Z") }),
  bodyHtml: `<p>by ${author}</p>`,
  canDelete: false,
  replyCount: children.length,
  children,
});
const page = (threads: CommentNode[], parent: Ref): CommentPage => ({
  threads,
  parentKey: contentKey(parent.author, parent.permlink),
  asOf: "2026-12-22T12:00:00Z",
  nextOffset: null,
  loaded: threads.length,
  total: threads.length,
  parentUrl: null,
});

let send: ReturnType<typeof vi.fn>;
const deps = (): ThreadWritingDeps => ({ send: send as unknown as ThreadWritingDeps["send"], render: async (body) => `<p>${body}</p>`, wait: async () => undefined });

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  send = vi.fn(async () => OK);
});

const deeper = node("carol", "c2", { author: "vikisecrets", permlink: "c1" }, 2);
const viki = () => node("vikisecrets", "c1", post, 1, [deeper]);

async function renderThread(anchor: Ref, initialPage: CommentPage) {
  return renderWithApp(
    <CommentThreadProvider root={post} deps={deps()}>
      <RootCommentComposer post={post} />
      <CommentThreadView anchor={anchor} sort="new" initialPage={initialPage} />
    </CommentThreadProvider>,
    { session: testSession("alice") },
  );
}

/** Replies to the comment by `author` through its own Reply button and composer. */
async function replyTo(author: string, text: string) {
  const user = userEvent.setup();
  const comment = screen.getByRole("article", { name: `@${author}` });
  await user.click(within(comment).getAllByRole("button", { name: "Reply" })[0]);
  await user.type(await within(comment).findByRole("textbox"), text);
  // The comment's own Reply comes first, then its composer's (replies' buttons follow).
  await user.click(within(comment).getAllByRole("button", { name: "Reply" })[1]);
  await waitFor(() => expect(send).toHaveBeenCalled());
}

/** The article of the comment with this text, and the article it sits in (null at the top). */
function placeOf(text: string) {
  const copies = screen.getAllByText(text);
  return { copies: copies.length, parent: copies[0].closest("article")?.parentElement?.closest("article") ?? null };
}

describe("a new reply shows once, under its parent", () => {
  it("a top-level comment on the post's page", async () => {
    await renderThread(post, page([viki()], post));
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Add a comment" }));
    await user.type(screen.getByRole("textbox", { name: "Your comment" }), "Top hello");
    // The top composer's button comes before every comment's.
    await user.click(screen.getAllByRole("button", { name: "Reply" })[0]);
    await screen.findAllByText("Posted, appearing shortly");
    expect(placeOf("Top hello")).toEqual({ copies: 1, parent: null });
  });

  it("a reply at depth 1 and at depth 2 on the post's page", async () => {
    await renderThread(post, page([viki()], post));
    await replyTo("vikisecrets", "Depth one");
    await screen.findAllByText("Posted, appearing shortly");
    expect(placeOf("Depth one").copies).toBe(1);
    expect(placeOf("Depth one").parent).toBe(screen.getByRole("article", { name: "@vikisecrets" }));
    send.mockClear();
    await replyTo("carol", "Depth two");
    expect(placeOf("Depth two").copies).toBe(1);
    expect(placeOf("Depth two").parent).toBe(screen.getByRole("article", { name: "@carol" }));
  });

  it("a reply to the comment whose own page is open (its thread hangs from the post)", async () => {
    const anchor = { author: "vikisecrets", permlink: "c1" };
    await renderThread(anchor, page([viki()], post));
    await replyTo("vikisecrets", "On its page");
    await screen.findAllByText("Posted, appearing shortly");
    expect(placeOf("On its page").copies).toBe(1);
    expect(placeOf("On its page").parent).toBe(screen.getByRole("article", { name: "@vikisecrets" }));
  });
});
