// @vitest-environment jsdom
import { act, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { renderWithIntl } from "@/test/render";

import { FeedSkeleton, feedSkeletonOf } from "./post-feed-skeleton";
import { notePostOpening, postSkeletonLayout } from "./post-layout-hint";
import { PostPageSkeleton } from "./post-page-skeleton";

const m = vi.hoisted(() => ({ pathname: "/@alice/a-video" }));
vi.mock("next/navigation", () => ({ usePathname: () => m.pathname }));

/** Each section's loading state in its own layout, and the post page's in the layout it will have. */

describe("feed skeletons", () => {
  it("a posts scope: the grid for Videos, the posts elsewhere", () => {
    expect(feedSkeletonOf({ kind: "videos", source: "all" })).toBe("videos");
    expect(feedSkeletonOf({ kind: "all" })).toBe("posts");
    expect(feedSkeletonOf({ kind: "community", name: "hive-1" })).toBe("posts");
  });

  it("renders one skeleton per layout", () => {
    const { container, rerender } = renderWithIntl(<FeedSkeleton layout="posts" />);
    expect(container.querySelectorAll('[data-slot="post-card-skeleton"]').length).toBeGreaterThan(0);
    rerender(<FeedSkeleton layout="snaps" />);
    expect(container.querySelectorAll('[data-slot="snap-card-skeleton"]').length).toBeGreaterThan(0);
    rerender(<FeedSkeleton scope={{ kind: "videos", source: "3speak" }} />);
    expect(container.querySelectorAll('[data-slot="video-card-skeleton"]').length).toBeGreaterThan(0);
  });

  it("the post card skeleton carries the compact view's rules (no flash: the view is on <html>)", () => {
    const { container } = renderWithIntl(<FeedSkeleton layout="posts" />);
    const card = container.querySelector('[data-slot="post-card-skeleton"]');
    expect(card?.innerHTML).toContain("compact:hidden");
    expect(card?.innerHTML).toContain("compact:block");
  });
});

describe("the post page's skeleton", () => {
  it("follows the pressed card: a video opens as a watch page, else the article", () => {
    expect(postSkeletonLayout("/@alice/a-video", { url: "/@alice/a-video", layout: "watch" })).toBe("watch");
    expect(postSkeletonLayout("/post/alice/a-video", { url: "/@alice/a-video", layout: "watch" })).toBe("watch");
    expect(postSkeletonLayout("/@bob/other", { url: "/@alice/a-video", layout: "watch" })).toBe("article");
    expect(postSkeletonLayout("/@alice/a-video", null)).toBe("article");
  });

  it("renders the watch skeleton after a video card was pressed", () => {
    renderWithIntl(<PostPageSkeleton />);
    expect(document.querySelector('[data-slot="post-watch-skeleton"]')).toBeNull();
    act(() => notePostOpening("/@alice/a-video", true));
    expect(document.querySelector('[data-slot="post-watch-skeleton"]')).not.toBeNull();
    expect(screen.getByRole("status")).toBeTruthy();
  });
});
