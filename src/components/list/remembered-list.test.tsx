// @vitest-environment jsdom
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Activity, useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useSetSession } from "@/components/auth/session-provider";
import type { PostingDeps } from "@/components/content/posting-provider";
import { PostFeed } from "@/components/post/post-feed";
import type { PostFeedPage, PostSummary } from "@/domain/post/post";
import { toUserRef } from "@/domain/user/user";
import { renderWithApp, testSession } from "@/test/app-providers";

const loadMorePosts = vi.hoisted(() => vi.fn());
const loadMoreFollowingPosts = vi.hoisted(() => vi.fn());
const router = vi.hoisted(() => ({ bfcacheId: "visit-1", refresh: () => {}, replace: () => {} }));
vi.mock("@/domain/post/post.actions", () => ({ loadMorePosts }));
vi.mock("@/domain/feed/following.actions", () => ({ loadMoreFollowingPosts }));
vi.mock("@/domain/feed/for-you.actions", () => ({ loadMoreForYouPosts: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/domain/session/session.actions", () => ({}));
vi.mock("@/domain/signing/posting.actions", () => ({ signPosting: vi.fn(), recordPosting: vi.fn() }));
vi.mock("@/domain/vote/vote.actions", () => ({ loadVoteContext: vi.fn(), saveVotePreferences: vi.fn() }));
vi.mock("@/chain", async () => (await import("@/test/chain-mock")).chainMock);

const post = (id: number): PostSummary => ({
  id,
  author: toUserRef("erikah"),
  permlink: `p-${id}`,
  url: `/@erikah/p-${id}`,
  title: `Post ${id}`,
  excerpt: "",
  thumbnailUrl: null,
  community: null,
  topic: null,
  createdAt: "2026-12-18T12:00:00.000Z",
  replyCount: 0,
  likeCount: 0,
  payout: { paidOut: false, milliHbd: 1000 },
  mobileMedia: "none",
  video: null,
});
const page = (ids: number[], nextCursor: string | null): PostFeedPage => ({ posts: ids.map(post), nextCursor, asOf: "2026-12-19T12:00:00.000Z" });
const titles = () => screen.getAllByRole("article").map((article) => article.querySelector("h2, h3")?.textContent);

const scrollTo = vi.fn();
function scrollWindow(y: number) {
  Object.defineProperty(window, "scrollY", { value: y, configurable: true });
  window.dispatchEvent(new Event("scroll"));
}

beforeEach(() => {
  router.bfcacheId = "visit-1";
  scrollTo.mockReset();
  window.scrollTo = scrollTo as unknown as typeof window.scrollTo;
  scrollWindow(0);
  loadMorePosts.mockReset();
  loadMorePosts.mockImplementation(async (_sort: string, cursor: string) =>
    cursor === "c1" ? { success: true, data: page([3, 4], "c2") } : { success: true, data: page([5, 6], "c3") },
  );
});

/** The feed with two more pages loaded and the reader scrolled down to `y`. */
async function feedWithThreePages(y = 2400, options: Parameters<typeof renderWithApp>[1] = {}) {
  const user = userEvent.setup();
  const view = await renderWithApp(<PostFeed sort="hot" initialPage={page([1, 2], "c1")} />, options);
  await user.click(await screen.findByRole("button", { name: /load more/i }));
  await screen.findByText("Post 4");
  await user.click(await screen.findByRole("button", { name: /load more/i }));
  await screen.findByText("Post 6");
  await screen.findByRole("button", { name: /load more/i });
  scrollWindow(y);
  return view;
}

describe("a remembered feed", () => {
  it("comes back with every loaded page, in the order left, at the same scroll position, on the same history entry", async () => {
    const view = await feedWithThreePages(2400);
    // The page is left (the router let it go); going back lands on the same history entry.
    view.unmount();
    scrollWindow(0);
    // The server would now rank the first page differently: the reader still gets what they left.
    await renderWithApp(<PostFeed sort="hot" initialPage={page([9, 8], "x")} />);
    expect(titles()).toEqual(["Post 1", "Post 2", "Post 3", "Post 4", "Post 5", "Post 6"]);
    expect(scrollTo).toHaveBeenCalledWith({ top: 2400, behavior: "instant" });
    expect(loadMorePosts).toHaveBeenCalledTimes(2);
  });

  it("continues Load more from the restored cursor", async () => {
    const view = await feedWithThreePages();
    view.unmount();
    const user = userEvent.setup();
    loadMorePosts.mockResolvedValueOnce({ success: true, data: page([7], null) });
    await renderWithApp(<PostFeed sort="hot" initialPage={page([9], "x")} />);
    await user.click(screen.getByRole("button", { name: /load more/i }));
    expect(loadMorePosts).toHaveBeenLastCalledWith("hot", "c3", { kind: "all" });
    expect(await screen.findByText("Post 7")).toBeTruthy();
  });

  it("starts fresh at a new history entry (a link to the feed, not back)", async () => {
    const view = await feedWithThreePages();
    view.unmount();
    window.history.pushState(null, "", "/");
    await renderWithApp(<PostFeed sort="hot" initialPage={page([9, 8], "x")} />);
    expect(titles()).toEqual(["Post 9", "Post 8"]);
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("starts fresh when the router begins a new visit of a page it kept alive (Home clicked again)", async () => {
    let rerender = () => {};
    function KeptAlive() {
      const [, setCount] = useState(0);
      rerender = () => setCount((count) => count + 1);
      return <PostFeed sort="hot" initialPage={page([9, 8], "x")} />;
    }
    const user = userEvent.setup();
    await renderWithApp(<KeptAlive />);
    await user.click(await screen.findByRole("button", { name: /load more/i }));
    await screen.findByText("Post 5");
    router.bfcacheId = "visit-2";
    act(() => rerender());
    expect(titles()).toEqual(["Post 9", "Post 8"]);
  });

  it("on a page kept alive (React Activity): the same entry keeps the list, another entry starts it over at the top", async () => {
    let show: (visible: boolean) => void = () => {};
    function KeptAlive() {
      const [visible, setVisible] = useState(true);
      show = setVisible;
      return (
        <Activity mode={visible ? "visible" : "hidden"}>
          <PostFeed sort="hot" initialPage={page([1, 2], "c1")} />
        </Activity>
      );
    }
    const user = userEvent.setup();
    await renderWithApp(<KeptAlive />);
    await user.click(await screen.findByRole("button", { name: /load more/i }));
    await screen.findByText("Post 4");
    // Away and back on the same history entry (browser back): as it was, at the place it was left
    // (the browser's own restore is not trusted to have waited for the page).
    scrollWindow(1500);
    await act(async () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
    await act(async () => show(false));
    scrollWindow(0);
    await act(async () => show(true));
    expect(titles()).toEqual(["Post 1", "Post 2", "Post 3", "Post 4"]);
    expect(scrollTo).toHaveBeenCalledWith({ top: 1500, behavior: "instant" });
    expect(scrollTo).not.toHaveBeenCalledWith({ top: 0, behavior: "instant" });
    // Away, then shown again by a link (a new history entry): fresh, at the top.
    await act(async () => show(false));
    window.history.pushState(null, "", "/");
    await act(async () => show(true));
    expect(titles()).toEqual(["Post 1", "Post 2"]);
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "instant" });
    // Back to the first entry: the list left there comes back from its memory, at its scroll position.
    await act(async () => show(false));
    await act(async () => {
      const traversed = new Promise((resolve) => window.addEventListener("popstate", resolve, { once: true }));
      window.history.back();
      await traversed;
    });
    await act(async () => show(true));
    expect(titles()).toEqual(["Post 1", "Post 2", "Post 3", "Post 4"]);
  });

  it("is another list for another sort or scope", async () => {
    const view = await feedWithThreePages();
    view.unmount();
    await renderWithApp(<PostFeed sort="new" initialPage={page([9], "x")} />);
    expect(titles()).toEqual(["Post 9"]);
  });

  it("gives a per-user list back to its own account only", async () => {
    const user = userEvent.setup();
    loadMoreFollowingPosts.mockResolvedValue({ success: true, data: page([3], null) });
    const first = await renderWithApp(<PostFeed sort="following" initialPage={page([1], "c1")} />, { session: testSession("alice") });
    await user.click(screen.getByRole("button", { name: /load more/i }));
    await screen.findByText("Post 3");
    first.unmount();

    const other = await renderWithApp(<PostFeed sort="following" initialPage={page([7], "x")} />, { session: testSession("bob") });
    expect(titles()).toEqual(["Post 7"]);
    other.unmount();

    await renderWithApp(<PostFeed sort="following" initialPage={page([7], "x")} />, { session: testSession("alice") });
    expect(titles()).toEqual(["Post 1", "Post 3"]);
  });

  it("drops a per-user list kept alive by the router when the reader logs out", async () => {
    const user = userEvent.setup();
    loadMoreFollowingPosts.mockResolvedValue({ success: true, data: page([3], null) });
    let logOut = () => {};
    function LoggedIn() {
      const setSession = useSetSession();
      logOut = () => setSession(null);
      return <PostFeed sort="following" initialPage={page([1], "c1")} />;
    }
    await renderWithApp(<LoggedIn />, { session: testSession("alice") });
    await user.click(screen.getByRole("button", { name: /load more/i }));
    await screen.findByText("Post 3");
    act(() => logOut());
    expect(titles()).toEqual(["Post 1"]);
  });

  it("asks the viewer-state batch about the restored cards", async () => {
    const view = await feedWithThreePages();
    view.unmount();
    const fetchState = vi.fn<NonNullable<PostingDeps["fetchState"]>>(async () => null);
    await renderWithApp(<PostFeed sort="hot" initialPage={page([9], "x")} />, { session: testSession("alice"), postingDeps: { fetchState } });
    // The batch is sent after a short debounce: wait for it, not for a fixed time (a loaded machine is slower).
    await waitFor(() => {
      const asked = fetchState.mock.calls.flatMap(([request]) => request.votes.map((target) => target.permlink));
      expect(asked).toEqual(expect.arrayContaining(["p-1", "p-3", "p-6"]));
    });
  });
});
