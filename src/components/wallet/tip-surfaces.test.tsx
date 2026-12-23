// @vitest-environment jsdom
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { sampleWallet } from "@/app/dev/ui/wallet-sample";
import { AuthorCommentCard } from "@/components/comment/author-comment-card";
import { CommentList } from "@/components/comment/comment-thread";
import { CommentThreadProvider } from "@/components/comment/comment-thread-context";
import { PostCard } from "@/components/post/post-card";
import { PostDetail } from "@/components/post/post-detail";
import { SnapCard } from "@/components/snap/snap-card";
import type { AuthorComment } from "@/domain/comment/comment";
import { pendingCommentNode } from "@/domain/comment/comment-edits";
import type { PostDetail as PostDetailDto } from "@/domain/post/post";
import type { SnapSummary } from "@/domain/snap/snap";
import { toUserRef } from "@/domain/user/user";
import { renderWithApp, testSession } from "@/test/app-providers";
import { chainMock } from "@/test/chain-mock";

/**
 * Tip on every surface that shows a Hive comment (post card, post page, snap card, a reply in a
 * thread, a profile's comment card) opens the wallet's one Send dialog with the author filled in,
 * the quick amounts and a memo pointing to the content. Nothing is sent here.
 */

const m = vi.hoisted(() => ({ loadMyWallet: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn() }) }));
vi.mock("@/domain/session/session.actions", () => ({}));
vi.mock("@/domain/signing/posting.actions", () => ({ signPosting: vi.fn(), recordPosting: vi.fn() }));
vi.mock("@/domain/vote/vote.actions", () => ({ loadVoteContext: vi.fn(), saveVotePreferences: vi.fn() }));
vi.mock("@/domain/content/content.actions", () => ({ previewBody: vi.fn() }));
vi.mock("@/domain/comment/comment.actions", () => ({ loadCommentSource: vi.fn() }));
vi.mock("@/chain", async () => (await import("@/test/chain-mock")).chainMock);
vi.mock("@/domain/wallet/wallet.actions", () => ({
  loadMyWallet: m.loadMyWallet,
  refreshWallet: vi.fn(),
  checkAccountExists: vi.fn(),
  loadMoreWalletHistory: vi.fn(),
}));

const NOW = "2026-12-22T12:00:00.000Z";
const payout = { amount: "$1.20", paidOut: false, milliHbd: 1200 };
const visible = { hidden: false, reasons: [] };

const post: PostDetailDto = {
  id: 7,
  author: toUserRef("erikah"),
  permlink: "almost-winter",
  url: "/@erikah/almost-winter",
  title: "Almost Winter",
  excerpt: "Snow.",
  thumbnailUrl: null,
  community: null,
  topic: null,
  createdAt: "2026-12-21T12:00:00.000Z",
  replyCount: 2,
  likeCount: 3,
  payout,
  mobileMedia: "excerpt",
  video: null,
  bodyHtml: "<p>Snow.</p>",
  tags: [],
  editedAt: null,
  visibility: visible,
  payoutDaysLeft: 6,
  asOf: NOW,
};

const snap: SnapSummary = {
  id: 9,
  author: toUserRef("mengao"),
  permlink: "snap-1",
  url: "/@mengao/snap-1",
  source: { container: "peak.snaps", app: "PeakD" },
  createdAt: "2026-12-22T11:00:00.000Z",
  bodyHtml: "<p>gm</p>",
  replyCount: 0,
  likeCount: 1,
  payout,
};

const root = { author: "erikah", permlink: "almost-winter" };
const reply = { ...pendingCommentNode({ author: "carol", permlink: "re-1", parent: root, depth: 1, now: new Date(NOW) }), bodyHtml: "<p>nice</p>" };

const authorComment: AuthorComment = {
  key: "dave/re-2",
  author: toUserRef("dave"),
  permlink: "re-2",
  url: "/@dave/re-2",
  bodyHtml: "<p>agreed</p>",
  createdAt: "2026-12-22T10:00:00.000Z",
  editedAt: null,
  replyCount: 0,
  likeCount: 0,
  payout,
  visibility: visible,
  thread: { title: "Almost Winter", author: toUserRef("erikah") },
};

const thread = (children: ReactNode) => (
  <CommentThreadProvider root={root} deps={{ send: vi.fn(), render: async (body) => body, wait: async () => undefined }}>
    {children}
  </CommentThreadProvider>
);

beforeEach(() => {
  vi.clearAllMocks();
  m.loadMyWallet.mockResolvedValue({ success: true, data: sampleWallet("alice") });
  chainMock.isWalletConnected.mockResolvedValue(true);
});

describe.each([
  ["a post card", <PostCard key="card" post={post} reference={NOW} />, "erikah", "/@erikah/almost-winter"],
  ["the post page", <PostDetail key="page" post={post} />, "erikah", "/@erikah/almost-winter"],
  ["a snap card", <SnapCard key="snap" snap={snap} reference={NOW} />, "mengao", "/@mengao/snap-1"],
  ["a reply in a thread", thread(<CommentList comments={[reply]} reference={NOW} parentKey="erikah/almost-winter" />), "carol", "/@carol/re-1"],
  ["a profile's comment card", <AuthorCommentCard key="comment" comment={authorComment} reference={NOW} />, "dave", "/@dave/re-2"],
])("Tip on %s", (_, ui, author, path) => {
  it("opens the wallet's Send dialog for the author, with quick amounts and a memo pointing to the content", async () => {
    const user = userEvent.setup();
    await renderWithApp(ui, { session: testSession("alice") });
    await user.click(screen.getAllByRole("button", { name: "Tip" })[0]);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: "Send" })).toBeTruthy();
    expect((await within(dialog).findByLabelText<HTMLInputElement>("Recipient")).value).toBe(author);
    expect(within(dialog).getByLabelText<HTMLInputElement>("Memo (optional)").value).toContain(path);
    expect(within(dialog).getByRole("button", { name: /^1\.000/ })).toBeTruthy();
    expect(chainMock.broadcastWithActiveKey).not.toHaveBeenCalled();
  });
});
