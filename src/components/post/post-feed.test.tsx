// @vitest-environment jsdom
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { toCommunityRef } from "@/domain/community/community";
import type { PostFeedPage, PostSummary } from "@/domain/post/post";
import { toUserRef } from "@/domain/user/user";
import { renderWithApp } from "@/test/app-providers";

import { PostFeed } from "./post-feed";

const loadMorePosts = vi.hoisted(() => vi.fn());
vi.mock("@/domain/post/post.actions", () => ({ loadMorePosts }));
vi.mock("@/components/ui/toast", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/domain/session/session.actions", () => ({}));
vi.mock("@/domain/signing/posting.actions", () => ({ signPosting: vi.fn(), recordPosting: vi.fn() }));
vi.mock("@/domain/vote/vote.actions", () => ({ loadVoteContext: vi.fn(), saveVotePreferences: vi.fn() }));
vi.mock("@/chain", async () => (await import("@/test/chain-mock")).chainMock);

const post = (id: number, title: string): PostSummary => ({
  id,
  author: toUserRef("erikah"),
  permlink: `p-${id}`,
  url: `/@erikah/p-${id}`,
  title,
  excerpt: "",
  thumbnailUrl: null,
  community: toCommunityRef("hive-194913", "Photography Lovers"),
  topic: null,
  createdAt: "2026-12-18T12:00:00.000Z",
  replyCount: 0,
  likeCount: 0,
  payout: { amount: "$1.00", paidOut: false, milliHbd: 1000 },
  mobileMedia: "none",
  video: null,
});

const page = (posts: PostSummary[], nextCursor: string | null = null): PostFeedPage => ({ posts, nextCursor, asOf: "2026-12-19T12:00:00.000Z" });
const community = { kind: "community", name: "hive-194913" } as const;

describe("PostFeed", () => {
  it("puts pinned posts first with a badge, and does not repeat them below", async () => {
    // A pinned post read from HafSQL carries another id space: it is matched by URL.
    const pinned = { ...post(9_000_001, "House rules"), url: "/@erikah/p-2", permlink: "p-2" };
    await renderWithApp(<PostFeed sort="hot" scope={community} initialPage={page([post(1, "First"), post(2, "House rules")])} pinned={[pinned]} />);
    const articles = screen.getAllByRole("article");
    expect(articles).toHaveLength(2);
    expect(within(articles[0]).getByText("Pinned")).toBeTruthy();
    expect(within(articles[0]).getByRole("link", { name: "House rules" })).toBeTruthy();
    expect(within(articles[1]).queryByText("Pinned")).toBeNull();
  });

  it("leaves the community out of the cards inside a community, not on a topic", async () => {
    const { unmount } = await renderWithApp(<PostFeed sort="new" scope={community} initialPage={page([post(1, "First")])} />);
    expect(screen.queryByRole("link", { name: "Photography Lovers" })).toBeNull();
    unmount();
    await renderWithApp(<PostFeed sort="new" scope={{ kind: "topic", tag: "photography" }} initialPage={page([post(1, "First")])} />);
    expect(screen.getByRole("link", { name: "Photography Lovers" })).toBeTruthy();
  });

  it("asks for the next page of the same scope", async () => {
    const user = userEvent.setup();
    loadMorePosts.mockResolvedValue({ success: true, data: page([post(3, "Third")]) });
    await renderWithApp(<PostFeed sort="new" scope={community} initialPage={page([post(1, "First")], "cursor-1")} />);
    await user.click(screen.getByRole("button", { name: /load more/i }));
    expect(loadMorePosts).toHaveBeenCalledWith("new", "cursor-1", community);
    expect(await screen.findByRole("link", { name: "Third" })).toBeTruthy();
  });

  it("says when a community or topic has no recent posts", async () => {
    await renderWithApp(<PostFeed sort="new" scope={community} initialPage={page([])} />);
    expect(screen.getByText(/No public posts here recently/)).toBeTruthy();
  });
});
