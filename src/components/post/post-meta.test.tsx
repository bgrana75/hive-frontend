// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { PostSummary } from "@/domain/post/post";
import { renderWithIntl } from "@/test/render";

import { PostMeta, type PostMetaProps } from "./post-meta";

const post: PostMetaProps["post"] = {
  author: { name: "storicious", avatarUrl: "https://images.hive.blog/u/storicious/avatar/small", profileUrl: "/@storicious" },
  authorReputation: 72,
  community: { name: "hive-194913", title: "Photography Lovers", url: "/c/hive-194913", avatarUrl: "https://images.hive.blog/u/hive-194913/avatar/small" },
  topic: null,
  createdAt: "2026-12-18T18:00:00.000Z",
} satisfies Partial<PostSummary>;

const reference = "2026-12-19T12:00:00.000Z";
const line = () => document.querySelector('[data-slot="post-meta"] > div');

describe("PostMeta", () => {
  it("shows the author's reputation after the name: a quiet pill, not part of the link, labelled for readers", () => {
    renderWithIntl(<PostMeta post={post} reference={reference} />);
    const author = screen.getByRole("link", { name: "@storicious" });
    const score = document.querySelector('[data-slot="reputation"]');
    expect(score?.textContent).toBe("72Reputation 72");
    expect(score?.getAttribute("title")).toBe("Reputation 72");
    expect(score?.querySelector("[aria-hidden]")?.textContent).toBe("72");
    // The smallest muted Badge: a quiet pill no taller than the 22px line.
    expect(score?.className).toContain("text-muted-foreground");
    expect(score?.className).toContain("bg-muted");
    expect(score?.className).toContain("h-[18px]");
    expect(author.contains(score)).toBe(false);
    expect(author.compareDocumentPosition(score as Node) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows nothing for a reputation we do not hold, and none without the author", () => {
    const { rerender } = renderWithIntl(<PostMeta post={{ ...post, authorReputation: undefined }} reference={reference} />);
    expect(document.querySelector('[data-slot="reputation"]')).toBeNull();
    rerender(<PostMeta post={post} reference={reference} hideAuthor />);
    expect(document.querySelector('[data-slot="reputation"]')).toBeNull();
  });

  it("puts every word on one baseline: a baseline row, the byline and the place as inline text with their pictures centred", () => {
    renderWithIntl(<PostMeta post={post} reference={reference} />);
    expect(line()?.className).toContain("items-baseline");
    // An inline-flex link led by its avatar takes the avatar's bottom as its baseline and lifts the name (2026-12-28).
    const author = screen.getByRole("link", { name: "@storicious" });
    expect(author.className).not.toContain("inline-flex");
    expect(author.querySelector("span")?.className).toContain("align-middle");
    const place = screen.getByRole("link", { name: "Photography Lovers" });
    expect(place.className).not.toContain("inline-flex");
    expect(place.querySelector("span")?.className).toContain("align-middle");
  });

  it("lets the place give way to its picture alone, still named, and steps the score aside on a narrow line", () => {
    renderWithIntl(<PostMeta post={post} reference={reference} />);
    const place = screen.getByRole("link", { name: "Photography Lovers" });
    expect(place.getAttribute("title")).toBe("Photography Lovers");
    expect(place.parentElement?.className).toContain("@container/place");
    expect(place.lastElementChild?.className).toContain("@min-[4.5rem]/place:inline");
    expect(document.querySelector('[data-slot="reputation"]')?.parentElement?.className).toContain("@min-[18rem]:inline");
  });
});
