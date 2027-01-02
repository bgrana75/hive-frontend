// @vitest-environment jsdom
import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { toCommunityRef } from "@/domain/community/community";
import type { PostFeedPage, PostSummary } from "@/domain/post/post";
import { toUserRef } from "@/domain/user/user";
import { renderWithApp, testSession } from "@/test/app-providers";

import { PostFeed } from "./post-feed";

const loadMorePosts = vi.hoisted(() => vi.fn());
const loadMoreForYouPosts = vi.hoisted(() => vi.fn());
vi.mock("@/domain/post/post.actions", () => ({ loadMorePosts }));
vi.mock("@/domain/feed/for-you.actions", () => ({ loadMoreForYouPosts }));
const toast = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), dismiss: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ toast }));
vi.mock("@/domain/not-interested/not-interested.actions", () => ({ markNotInterested: vi.fn() }));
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
  payout: { paidOut: false, milliHbd: 1000 },
  mobileMedia: "none",
  video: null,
});

const page = (posts: PostSummary[], nextCursor: string | null = null): PostFeedPage => ({ posts, nextCursor, asOf: "2026-12-19T12:00:00.000Z" });
const community = { kind: "community", name: "hive-194913" } as const;

describe("PostFeed", () => {
  /** Posting deps whose viewer state says the viewer marked `marked` Not interested, and whose sends succeed. */
  const markedDeps = (marked: string[], send = vi.fn(async () => ({ ok: true as const }))) => ({
    flag: {
      fetchFlags: async ({ notInterested = [] }: { notInterested?: string[] }) => ({
        follows: {},
        communities: {},
        saves: {},
        reblogs: {},
        notInterested: Object.fromEntries(notInterested.map((key) => [key, marked.includes(key)])),
      }),
      send,
    },
  });

  it("hides the cards the viewer marked Not interested, except on the Not interested page", async () => {
    const initial = page([post(1, "Keep"), post(2, "Not for me")]);
    const { unmount } = await renderWithApp(<PostFeed sort="hot" initialPage={initial} />, { session: testSession("me"), postingDeps: markedDeps(["erikah/p-2"]) });
    await vi.waitFor(() => expect(screen.queryByRole("link", { name: "Not for me" })).toBeNull());
    expect(screen.getByRole("link", { name: "Keep" })).toBeTruthy();
    unmount();
    await renderWithApp(<PostFeed sort="new" initialPage={initial} showNotInterested />, { session: testSession("me"), postingDeps: markedDeps(["erikah/p-2"]) });
    expect(screen.getByRole("link", { name: "Not for me" })).toBeTruthy();
  });

  it("marking from the menu hides the card at once and offers Undo", async () => {
    const user = userEvent.setup();
    const send = vi.fn(async () => ({ ok: true as const }));
    await renderWithApp(<PostFeed sort="hot" initialPage={page([post(1, "Keep"), post(2, "Not for me")])} />, {
      session: testSession("me"),
      postingDeps: markedDeps([], send),
    });
    const card = screen.getByRole("link", { name: "Not for me" }).closest("article") as HTMLElement;
    await user.click(within(card).getByRole("button", { name: "More actions" }));
    await user.click(within(await screen.findByRole("menu")).getByRole("menuitemcheckbox", { name: "Not interested" }));
    await vi.waitFor(() => expect(screen.queryByRole("link", { name: "Not for me" })).toBeNull());
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ account: "me" }), "notInterested", "erikah/p-2", true);
    expect(toast).toHaveBeenCalledWith("Hidden. You will see fewer posts like this.", expect.objectContaining({ action: expect.objectContaining({ label: "Undo" }) }));
    const undo = (toast.mock.calls.at(-1)?.[1] as { action: { onClick: () => void } }).action;
    await act(async () => undo.onClick());
    await screen.findByRole("link", { name: "Not for me" });
    expect(send).toHaveBeenLastCalledWith(expect.objectContaining({ account: "me" }), "notInterested", "erikah/p-2", false);
  });

  it("For you: puts the one \"You're caught up\" line above the first post shown lately, also on a later page", async () => {
    const user = userEvent.setup();
    loadMoreForYouPosts.mockResolvedValue({ success: true, data: { ...page([post(3, "Seen yesterday"), post(4, "Seen too")]), caughtUpAt: 3 } });
    await renderWithApp(<PostFeed sort="for-you" initialPage={page([post(1, "New one"), post(2, "New two")], "c1")} />);
    expect(screen.queryByRole("separator", { name: "You're caught up" })).toBeNull();
    await user.click(screen.getByRole("button", { name: /load more/i }));
    await screen.findByRole("link", { name: "Seen yesterday" });
    const line = screen.getAllByRole("separator", { name: "You're caught up" });
    expect(line).toHaveLength(1);
    const order = [...document.querySelectorAll("[data-slot=caught-up-divider], article")].map((node) => node.getAttribute("data-slot") ?? node.querySelector("h2, h3")?.textContent);
    expect(order.indexOf("caught-up-divider")).toBe(2);
  });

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

  it("streams a short first page's next page in: mirror cards at once, the chain's after them, then Load more", async () => {
    let resolve: (value: PostFeedPage | null) => void = () => {};
    const continuation = new Promise<PostFeedPage | null>((done) => (resolve = done));
    await renderWithApp(<PostFeed sort="new" scope={community} initialPage={page([post(1, "From the mirror")], "chain-1")} continuation={continuation} />);
    expect(screen.getByRole("link", { name: "From the mirror" })).toBeTruthy();
    // While the chain is read: no Load more (it would ask for the same page), no end note.
    expect(screen.queryByRole("button", { name: /load more/i })).toBeNull();
    resolve(page([post(2, "From the chain")], "chain-2"));
    expect(await screen.findByRole("link", { name: "From the chain" })).toBeTruthy();
    expect(screen.getAllByRole("article")).toHaveLength(2);
    expect(screen.getByRole("button", { name: /load more/i })).toBeTruthy();
  });

  it("an empty first page waits for the streamed page instead of saying the community is empty", async () => {
    let resolve: (value: PostFeedPage | null) => void = () => {};
    const continuation = new Promise<PostFeedPage | null>((done) => (resolve = done));
    await renderWithApp(<PostFeed sort="new" scope={community} initialPage={page([], "chain-1")} continuation={continuation} />);
    expect(screen.queryByText(/No public posts here recently/)).toBeNull();
    resolve(page([post(7, "Older post")]));
    expect(await screen.findByRole("link", { name: "Older post" })).toBeTruthy();
    // The chain ended: now, and only now, the list is caught up.
    expect(screen.getByText("You're all caught up.")).toBeTruthy();
  });

  it("a streamed page that failed leaves Load more to ask again", async () => {
    await renderWithApp(<PostFeed sort="new" scope={community} initialPage={page([post(1, "First")], "chain-1")} continuation={Promise.resolve(null)} />);
    expect(await screen.findByRole("button", { name: /load more/i })).toBeTruthy();
  });

  it("ends a community's or topic's Hot with the way to its older posts in New, not \"all caught up\"", async () => {
    const { unmount } = await renderWithApp(<PostFeed sort="hot" scope={community} initialPage={page([post(1, "Hot one")])} />);
    expect(screen.queryByText("You're all caught up.")).toBeNull();
    expect(screen.getByText(/Older posts are in New/)).toBeTruthy();
    expect(screen.getByText("See older posts").closest("a")?.getAttribute("href")).toBe("/c/hive-194913?sort=new");
    unmount();
    await renderWithApp(<PostFeed sort="hot" scope={{ kind: "topic", tag: "skate" }} initialPage={page([])} />);
    expect(screen.getByText("Nothing in Hot this week")).toBeTruthy();
    expect(screen.getByText("See older posts").closest("a")).toBeTruthy();
  });

  it("home Hot still ends with \"all caught up\"", async () => {
    await renderWithApp(<PostFeed sort="hot" initialPage={page([post(1, "Hot one")])} />);
    expect(screen.getByText("You're all caught up.")).toBeTruthy();
  });

  it("shows a post once when the next page (from the chain, another id) repeats it", async () => {
    const user = userEvent.setup();
    const natal = post(1, "Natal de 40 °C");
    loadMorePosts.mockResolvedValue({ success: true, data: page([{ ...natal, id: 152159844 }, post(3, "Older")]) });
    await renderWithApp(<PostFeed sort="new" scope={{ kind: "author", name: "erikah" }} initialPage={page([post(2, "Newest"), natal], "cursor-1")} />);
    await user.click(screen.getByRole("button", { name: /load more/i }));
    expect(await screen.findByRole("link", { name: "Older" })).toBeTruthy();
    expect(screen.getAllByRole("link", { name: "Natal de 40 °C" })).toHaveLength(1);
    expect(screen.getAllByRole("article")).toHaveLength(3);
  });
});

