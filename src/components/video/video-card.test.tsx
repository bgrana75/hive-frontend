// @vitest-environment jsdom
import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { PostSummary } from "@/domain/post/post";
import { renderWithApp } from "@/test/app-providers";

import { VideoCard } from "./video-card";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/domain/session/session.actions", () => ({}));
vi.mock("@/domain/signing/posting.actions", () => ({ signPosting: vi.fn(), recordPosting: vi.fn() }));
vi.mock("@/chain", async () => (await import("@/test/chain-mock")).chainMock);

const post: PostSummary = {
  id: 9,
  author: { name: "cahlen", avatarUrl: "https://images.hive.blog/u/cahlen/avatar/small", profileUrl: "/@cahlen" },
  permlink: "christmas-songs-960",
  url: "/@cahlen/christmas-songs-960",
  title: "Christmas Songs",
  excerpt: "It's Christmas Eve and I figured it was a good time to learn a few festive tunes.",
  thumbnailUrl: "https://images.hive.blog/p/abc?format=match&mode=fit",
  video: { provider: "3speak", id: "cahlen/lqxc3mvh", url: "https://3speak.tv/watch?v=cahlen/lqxc3mvh", name: "3Speak" },
  community: { name: "hive-181335", title: "Threespeak", url: "/c/hive-181335", avatarUrl: "https://images.hive.blog/u/hive-181335/avatar/small" },
  topic: null,
  createdAt: "2026-12-24T20:56:30.000Z",
  replyCount: 8,
  likeCount: 1240,
  payout: { paidOut: false, milliHbd: 99_000 },
  mobileMedia: "image",
};

describe("VideoCard", () => {
  it("links the title to the watch page and shows the author, place, source and compact counts, no excerpt, payout or player", async () => {
    const { container } = await renderWithApp(<VideoCard post={post} reference="2026-12-25T15:00:00.000Z" />);
    const card = screen.getByRole("article", { name: "Christmas Songs" });
    expect(within(card).getByRole("link", { name: "Christmas Songs" }).getAttribute("href")).toBe("/@cahlen/christmas-songs-960");
    expect(within(card).getByText("Threespeak")).toBeTruthy();
    expect(within(card).getByText("3Speak")).toBeTruthy();
    expect(within(card).getByLabelText("1,240 likes")).toBeTruthy();
    expect(within(card).getByLabelText("8 comments")).toBeTruthy();
    expect(card.textContent).not.toContain("festive tunes");
    expect(card.textContent).not.toContain("$");
    expect(container.querySelector("iframe, video")).toBeNull();
  });

  it("shows the muted panel without a still, and leaves the place out of a row card", async () => {
    await renderWithApp(<VideoCard post={{ ...post, thumbnailUrl: null }} reference="2026-12-25T15:00:00.000Z" layout="row" />);
    const card = screen.getByRole("article", { name: "Christmas Songs" });
    expect(card.querySelector("img")).toBeNull();
    expect(within(card).queryByText("Threespeak")).toBeNull();
    expect(within(card).getByRole("heading", { level: 3 })).toBeTruthy();
  });
});
