// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DOUBLE_TAP } from "@/lib/double-tap";

import type { PostSummary } from "@/domain/post/post";
import { likeHeart, renderWithApp, testSession } from "@/test/app-providers";

import { PostCard } from "./post-card";

const toast = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ toast }));
const push = vi.hoisted(() => vi.fn());
const notePostOpening = vi.hoisted(() => vi.fn());
vi.mock("./post-layout-hint", () => ({ notePostOpening }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push }) }));
vi.mock("@/domain/session/session.actions", () => ({}));
vi.mock("@/domain/signing/posting.actions", () => ({ signPosting: vi.fn(), recordPosting: vi.fn() }));
vi.mock("@/domain/vote/vote.actions", () => ({ loadVoteContext: vi.fn(), saveVotePreferences: vi.fn() }));
vi.mock("@/chain", async () => (await import("@/test/chain-mock")).chainMock);
vi.mock("@/domain/wallet/wallet.actions", () => ({
  loadMyWallet: vi.fn(async () => ({ success: false, error: "unavailable" })),
  refreshWallet: vi.fn(),
  checkAccountExists: vi.fn(),
  loadMoreWalletHistory: vi.fn(),
}));


const post: PostSummary = {
  id: 7,
  author: { name: "erikah", avatarUrl: "https://images.hive.blog/u/erikah/avatar/small", profileUrl: "/@erikah" },
  permlink: "almost-winter",
  url: "/@erikah/almost-winter",
  title: "Almost Winter",
  excerpt: "Snow, a nice word and an even nicer phenomenon.",
  thumbnailUrl: "https://images.hive.blog/p/abc?format=match&mode=fit",
  community: {
    name: "hive-194913",
    title: "Photography Lovers",
    url: "/c/hive-194913",
    avatarUrl: "https://images.hive.blog/u/hive-194913/avatar/small",
  },
  topic: null,
  createdAt: "2026-12-18T12:00:00.000Z",
  replyCount: 22,
  likeCount: 86,
  payout: { paidOut: false, milliHbd: 14990 },
  mobileMedia: "image",
  video: null,
};

const reference = "2026-12-19T12:00:00.000Z";

describe("PostCard", () => {
  it("shows the video a post leads with as a playable video, its still on it, instead of the image", async () => {
    const video = { provider: "3speak" as const, id: "vitorinov1deos/oinu4gef", url: "https://play.3speak.tv/watch?v=vitorinov1deos/oinu4gef", name: "3Speak" };
    await renderWithApp(<PostCard post={{ ...post, video }} reference={reference} />);
    const facade = screen.getByRole("link", { name: "Play the 3Speak video" });
    expect(facade.querySelector("img")).toBeTruthy();
    expect(document.querySelector('[data-slot="content-image"]')).toBeNull();
    // The title still opens the post.
    expect(screen.getByRole("link", { name: "Almost Winter" }).getAttribute("href")).toBe("/@erikah/almost-winter");
  });

  it("links the title, community and author from the DTO's URLs", async () => {
    await renderWithApp(<PostCard post={post} reference={reference} />);
    expect(screen.getByRole("article", { name: "Almost Winter" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Almost Winter" }).getAttribute("href")).toBe("/@erikah/almost-winter");
    expect(screen.getByRole("link", { name: "Photography Lovers" }).getAttribute("href")).toBe("/c/hive-194913");
    expect(screen.getByRole("link", { name: "@erikah" }).getAttribute("href")).toBe("/@erikah");
    // ActionBar renders the comments link through Button, which gives it role="button".
    expect(screen.getByRole("button", { name: /22 comments/ }).getAttribute("href")).toBe("/@erikah/almost-winter");
  });

  it("leads the meta line with the author in bold, the community quiet at its far end (owner, 2026-12-26, like PeakD)", async () => {
    await renderWithApp(<PostCard post={post} reference={reference} />);
    const author = screen.getByRole("link", { name: "@erikah" });
    const community = screen.getByRole("link", { name: "Photography Lovers" });
    expect(author.compareDocumentPosition(community) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(author.className).toContain("font-semibold");
    expect(community.className).not.toContain("font-semibold");
    expect(community.closest('[data-slot="post-place"]')).toBeTruthy();
    expect(community.querySelector("[data-slot='avatar']")).toBeTruthy();
    expect(document.querySelector('[data-slot="post-meta"]')?.getAttribute("data-place")).toBe("community");
  });

  it("puts the topic at the far end for a post in no community", async () => {
    await renderWithApp(<PostCard post={{ ...post, community: null, topic: { tag: "photography", url: "/t/photography" } }} reference={reference} />);
    const topic = screen.getByRole("link", { name: "#photography" });
    expect(topic.closest('[data-slot="post-place"]')).toBeTruthy();
    expect(screen.getByRole("link", { name: "@erikah" }).className).toContain("font-semibold");
    expect(document.querySelector('[data-slot="post-meta"]')?.getAttribute("data-place")).toBe("topic");
  });

  it("shows no place for a post with neither community nor topic", async () => {
    await renderWithApp(<PostCard post={{ ...post, community: null, topic: null }} reference={reference} />);
    expect(document.querySelector('[data-slot="post-place"]')).toBeNull();
    expect(document.querySelector('[data-slot="post-meta"]')?.getAttribute("data-place")).toBe("none");
  });

  it("leaves the community out on the community's own feed", async () => {
    await renderWithApp(<PostCard post={post} reference={reference} hideCommunity />);
    expect(screen.queryByRole("link", { name: "Photography Lovers" })).toBeNull();
    expect(screen.getByRole("link", { name: "@erikah" }).className).toContain("font-semibold");
  });

  it("shows the excerpt, the image with alt text, the like count and the payout", async () => {
    await renderWithApp(<PostCard post={post} reference={reference} />);
    expect(screen.getByText(post.excerpt)).toBeTruthy();
    // Inside the picture link, hidden from screen readers: the title is the link they hear.
    const image = screen.getByRole("img", { name: "Image from the post “Almost Winter”", hidden: true });
    expect(image.getAttribute("loading")).toBe("lazy");
    expect(likeHeart(86)).toBeTruthy();
    expect(screen.getByText("$14.99")).toBeTruthy();
  });

  it("shows a single picture as before: no gallery", async () => {
    await renderWithApp(<PostCard post={post} reference={reference} />);
    expect(document.querySelector('[data-slot="image-carousel"]')).toBeNull();
    expect(screen.queryByRole("button", { name: "Next picture" })).toBeNull();
  });

  it("shows several pictures as a gallery whose arrows move it and never open the post", async () => {
    const images = [post.thumbnailUrl ?? "", "https://images.hive.blog/p/two", "https://images.hive.blog/p/three"];
    await renderWithApp(<PostCard post={{ ...post, images }} reference={reference} />);
    const gallery = screen.getByRole("region", { name: "Pictures" });
    expect(within(gallery).getByText("1 / 3")).toBeTruthy();
    const next = within(gallery).getByRole("button", { name: "Next picture" });
    expect(next.closest("a")).toBeNull();
    const before = window.location.href;
    await userEvent.click(next);
    expect(within(gallery).getByText("2 / 3")).toBeTruthy();
    expect(window.location.href).toBe(before);
    // The title still opens the post; the gallery sits inside the double-tap surface.
    expect(screen.getByRole("link", { name: "Almost Winter" }).getAttribute("href")).toBe("/@erikah/almost-winter");
    expect(gallery.closest('[data-slot="double-tap-like"]')).toBeTruthy();
  });

  it("hides the excerpt on phones when the card shows an image", async () => {
    await renderWithApp(<PostCard post={post} reference={reference} />);
    expect(screen.getByText(post.excerpt).className).toContain("max-sm:hidden");
  });

  it("shows the topic instead of a community, and no image when there is none", async () => {
    await renderWithApp(
      <PostCard
        post={{ ...post, community: null, topic: { tag: "travel", url: "/t/travel" }, thumbnailUrl: null, mobileMedia: "excerpt" }}
        reference={reference}
      />,
    );
    expect(screen.getByRole("link", { name: "#travel" }).getAttribute("href")).toBe("/t/travel");
    expect(screen.queryByRole("img", { name: /Image from the post/ })).toBeNull();
    expect(screen.getByText(post.excerpt).className).toContain("line-clamp-3");
  });

  it("logged out: like, vote and tip open the login dialog, saying why", async () => {
    const user = userEvent.setup();
    await renderWithApp(<PostCard post={post} reference={reference} />);
    await user.click(likeHeart(86));
    expect(await screen.findByRole("dialog", { name: "Log in" })).toBeTruthy();
    expect(screen.getByText("Log in to like posts.")).toBeTruthy();
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Upvote with your Hive stake" }));
    expect(await screen.findByText("Log in to vote.")).toBeTruthy();
  });

  it("logged in: Tip opens the wallet's send dialog for the author", async () => {
    const user = userEvent.setup();
    await renderWithApp(<PostCard post={post} reference={reference} />, { session: testSession() });
    await user.click(screen.getByRole("button", { name: "Tip" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: "Send" })).toBeTruthy();
  });

  it("logged in: Save shows the viewer's saved state and toggles it at once, through the store", async () => {
    const user = userEvent.setup();
    const fetchState = vi.fn(async () => ({ votes: null, follows: null, communities: null, saves: { "erikah/almost-winter": false } }));
    const send = vi.fn(async () => ({ ok: true as const }));
    await renderWithApp(<PostCard post={post} reference={reference} />, {
      session: testSession(),
      postingDeps: { fetchState, flag: { send }, schedule: (run: () => void) => setTimeout(run, 0) },
    });
    await waitFor(() => expect(fetchState).toHaveBeenCalledWith(expect.objectContaining({ saves: [{ author: "erikah", permlink: "almost-winter" }] })));
    // The action row renders Save twice (labelled, and icon-only for phones); both follow one state.
    await user.click(screen.getAllByRole("button", { name: "Save" })[0]);
    for (const button of screen.getAllByRole("button", { name: "Save" })) expect(button.getAttribute("aria-pressed")).toBe("true");
    await waitFor(() => expect(send).toHaveBeenCalledWith(expect.objectContaining({ account: "alice" }), "save", "erikah/almost-winter", true));
  });

  it("logged out: Save opens the login dialog", async () => {
    const user = userEvent.setup();
    await renderWithApp(<PostCard post={post} reference={reference} />);
    await user.click(screen.getAllByRole("button", { name: "Save" })[0]);
    expect(await screen.findByText("Log in to save posts.")).toBeTruthy();
  });

  it("in the New users feed, ends the meta line with the author's account age; elsewhere shows none", async () => {
    const { unmount } = await renderWithApp(<PostCard post={{ ...post, newAuthorDays: 12 }} reference={reference} />);
    const badge = screen.getByText("New · 12 days");
    expect(badge.closest("[title]")?.getAttribute("title")).toBe("This account was created 12 days ago");
    unmount();
    await renderWithApp(<PostCard post={post} reference={reference} />);
    expect(screen.queryByText(/New ·/)).toBeNull();
  });

  it("shows the final payout without vote arrows after payout", async () => {
    await renderWithApp(<PostCard post={{ ...post, payout: { paidOut: true, milliHbd: 13240 } }} reference={reference} />);
    expect(screen.queryByRole("button", { name: "Upvote with your Hive stake" })).toBeNull();
    expect(screen.getByText("$13.24")).toBeTruthy();
  });

  describe("the picture opens the post; a double tap likes", () => {
    const images = [post.thumbnailUrl ?? "", "https://images.hive.blog/p/two", "https://images.hive.blog/p/three"];
    const picture = () => document.querySelector('[data-slot="picture-link"] img') as HTMLElement;
    const press = (element: Element, pointerType: string, x = 40, moveX = 0) => {
      fireEvent.pointerDown(element, { pointerType, isPrimary: true, clientX: x, clientY: 40 });
      fireEvent.pointerUp(element, { pointerType, isPrimary: true, clientX: x + moveX, clientY: 40 });
    };
    /** A finger's tap: the press, then the click the browser sends after it (returns whether it was let through). */
    const touchTap = (element: Element) => {
      press(element, "touch");
      return fireEvent.click(element);
    };

    beforeEach(() => {
      push.mockReset();
      notePostOpening.mockReset();
      Element.prototype.animate = vi.fn(() => ({ cancel: vi.fn() }) as unknown as Animation) as unknown as Element["animate"];
    });
    afterEach(() => vi.useRealTimers());

    it("is a link to the post, out of the tab order and hidden from screen readers (the title leads there)", async () => {
      await renderWithApp(<PostCard post={post} reference={reference} />);
      const link = picture().closest("a");
      expect(link?.getAttribute("href")).toBe("/@erikah/almost-winter");
      expect(link?.getAttribute("tabindex")).toBe("-1");
      expect(link?.getAttribute("aria-hidden")).toBe("true");
    });

    it("a single touch tap opens the post once the double-tap window has passed", async () => {
      await renderWithApp(<PostCard post={post} reference={reference} />, { session: testSession() });
      vi.useFakeTimers();
      expect(touchTap(picture())).toBe(false);
      act(() => vi.advanceTimersByTime(DOUBLE_TAP.maxGapMs - 1));
      expect(push).not.toHaveBeenCalled();
      expect(notePostOpening).not.toHaveBeenCalled();
      act(() => vi.advanceTimersByTime(2));
      expect(push).toHaveBeenCalledExactlyOnceWith("/@erikah/almost-winter", { scroll: true });
      expect(notePostOpening).toHaveBeenCalledExactlyOnceWith(false);
    });

    it("a double tap likes and does not open", async () => {
      await renderWithApp(<PostCard post={post} reference={reference} />, { session: testSession() });
      vi.useFakeTimers();
      touchTap(picture());
      touchTap(picture());
      act(() => vi.advanceTimersByTime(DOUBLE_TAP.maxGapMs * 2));
      expect(push).not.toHaveBeenCalled();
      expect(likeHeart(87).getAttribute("aria-pressed")).toBe("true");
    });

    it("a plain mouse click opens the post at once, through the link", async () => {
      await renderWithApp(<PostCard post={post} reference={reference} />);
      const image = picture();
      vi.useFakeTimers();
      fireEvent.pointerDown(image, { pointerType: "mouse", isPrimary: true });
      fireEvent.click(image);
      // Our handler let it through to Next's Link (which navigates itself) and noted the opening at once.
      expect(notePostOpening).toHaveBeenCalledExactlyOnceWith(false);
      act(() => vi.advanceTimersByTime(DOUBLE_TAP.maxGapMs * 2));
      expect(push).not.toHaveBeenCalled();
    });

    it("a modified or middle click is left to the browser as a link (a new tab): no in-app open", async () => {
      await renderWithApp(<PostCard post={post} reference={reference} />);
      vi.useFakeTimers();
      const image = picture();
      fireEvent.pointerDown(image, { pointerType: "mouse", isPrimary: true });
      expect(fireEvent.click(image, { metaKey: true })).toBe(true);
      fireEvent.pointerDown(image, { pointerType: "mouse", isPrimary: true });
      expect(fireEvent.click(image, { ctrlKey: true })).toBe(true);
      fireEvent.pointerDown(image, { pointerType: "mouse", isPrimary: true, button: 1 });
      fireEvent(image, new MouseEvent("auxclick", { bubbles: true, cancelable: true, button: 1 }));
      act(() => vi.advanceTimersByTime(DOUBLE_TAP.maxGapMs * 2));
      expect(push).not.toHaveBeenCalled();
      expect(notePostOpening).not.toHaveBeenCalled();
    });

    it("a press on the gallery's arrows or a swipe never opens the post", async () => {
      await renderWithApp(<PostCard post={{ ...post, images }} reference={reference} />, { session: testSession() });
      vi.useFakeTimers();
      const next = screen.getByRole("button", { name: "Next picture" });
      press(next, "touch");
      fireEvent.click(next);
      act(() => vi.advanceTimersByTime(DOUBLE_TAP.maxGapMs * 2));
      expect(push).not.toHaveBeenCalled();
      expect(screen.getByText("2 / 3")).toBeTruthy();
      // A sideways swipe on the picture: moves the gallery, opens nothing.
      const shown = document.querySelectorAll('[data-slot="picture-link"]')[1] as HTMLElement;
      fireEvent.pointerDown(shown, { pointerType: "touch", isPrimary: true, clientX: 200, clientY: 40 });
      fireEvent.pointerMove(shown, { pointerType: "touch", isPrimary: true, clientX: 80, clientY: 42 });
      fireEvent.pointerUp(shown, { pointerType: "touch", isPrimary: true, clientX: 80, clientY: 42 });
      fireEvent.click(shown);
      act(() => vi.advanceTimersByTime(DOUBLE_TAP.maxGapMs * 2));
      expect(push).not.toHaveBeenCalled();
      expect(screen.getByText("3 / 3")).toBeTruthy();
      // A tap on a gallery picture opens, as a single picture does.
      touchTap(document.querySelectorAll('[data-slot="picture-link"] img')[2]);
      act(() => vi.advanceTimersByTime(DOUBLE_TAP.maxGapMs + 1));
      expect(push).toHaveBeenCalledExactlyOnceWith("/@erikah/almost-winter", { scroll: true });
    });

    it("leaves a video card as it was: its facade plays, no picture link", async () => {
      const video = { provider: "3speak" as const, id: "vitorinov1deos/oinu4gef", url: "https://play.3speak.tv/watch?v=vitorinov1deos/oinu4gef", name: "3Speak" };
      await renderWithApp(<PostCard post={{ ...post, video }} reference={reference} />);
      expect(document.querySelector('[data-slot="picture-link"]')).toBeNull();
      expect(document.querySelector('[data-slot="double-tap-like"]')).toBeNull();
    });
  });
});
