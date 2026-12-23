// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { renderWithIntl } from "@/test/render";

import { FollowingFeedEmpty } from "./following-feed-empty";

describe("FollowingFeedEmpty", () => {
  it("logged out: invites to log in and comes back to the Following tab", () => {
    renderWithIntl(<FollowingFeedEmpty reason="logged-out" />);
    expect(screen.getByText("Posts from people you follow")).toBeTruthy();
    const link = screen.getByText("Log in").closest("a");
    expect(link?.getAttribute("href")).toBe(`/login?next=${encodeURIComponent("/?sort=following")}`);
  });

  it("follows nobody: points to Hot", () => {
    renderWithIntl(<FollowingFeedEmpty reason="no-follows" />);
    expect(screen.getByText("You don't follow anyone yet")).toBeTruthy();
    expect(screen.getByText("Browse Hot").closest("a")?.getAttribute("href")).toBe("/");
  });

  it("no recent posts: says so and points to Hot", () => {
    renderWithIntl(<FollowingFeedEmpty reason="no-posts" />);
    expect(screen.getByText("No recent posts from people you follow")).toBeTruthy();
    expect(screen.getByText("Browse Hot").closest("a")?.getAttribute("href")).toBe("/");
  });
});
