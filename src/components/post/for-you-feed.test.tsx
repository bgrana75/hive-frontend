// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { renderWithIntl } from "@/test/render";

import { ForYouFeedEmpty } from "./for-you-feed-empty";
import { ForYouNotice } from "./for-you-notice";

describe("the For-you tab's states", () => {
  it("logged out: invites to log in and comes back to the For you tab", () => {
    renderWithIntl(<ForYouFeedEmpty reason="logged-out" />);
    expect(screen.getByText("Posts picked for you")).toBeTruthy();
    expect(screen.getByText("Log in").closest("a")?.getAttribute("href")).toBe(`/login?next=${encodeURIComponent("/?sort=for-you")}`);
  });

  it("nothing left: points to Hot", () => {
    renderWithIntl(<ForYouFeedEmpty reason="no-posts" />);
    expect(screen.getByText("Browse Hot").closest("a")?.getAttribute("href")).toBe("/");
  });

  it("a gentle hint while there are no signals, a note with a Settings link when personalisation is off, nothing when personal", () => {
    const { unmount } = renderWithIntl(<ForYouNotice mode="cold" />);
    expect(screen.getByText(/Like and save posts you enjoy/)).toBeTruthy();
    unmount();
    const off = renderWithIntl(<ForYouNotice mode="off" />);
    expect(screen.getByText("Change it in Settings").closest("a")?.getAttribute("href")).toBe("/settings");
    off.unmount();
    const personal = renderWithIntl(<ForYouNotice mode="personal" />);
    expect(personal.container.textContent).toBe("");
  });
});
