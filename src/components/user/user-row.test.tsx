// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { renderWithIntl } from "@/test/render";

vi.mock("./follow-button", () => ({ FollowButton: ({ account }: { account: string }) => <span>follow {account}</span> }));

import { UserRows } from "./user-row";

const user = { name: "erikah", avatarUrl: "a", profileUrl: "/@erikah", displayName: "Érika", reputation: 61, about: "Photos" };

describe("UserRow", () => {
  it("a followers-list user: display name, @name and reputation, about, Follow", () => {
    renderWithIntl(<UserRows users={[user]} />);
    expect(screen.getByRole("link", { name: "Érika" }).getAttribute("href")).toBe("/@erikah");
    expect(screen.getByText("@erikah · reputation 61")).toBeTruthy();
    expect(screen.getByText("Photos")).toBeTruthy();
    expect(screen.getByText("follow erikah")).toBeTruthy();
  });

  it("a search result adds followers and recent posts to the same line", () => {
    renderWithIntl(<UserRows users={[{ ...user, followers: 1234, recentPosts: 3 }]} />);
    expect(screen.getByText("@erikah · reputation 61 · 1,234 followers · 3 recent posts")).toBeTruthy();
  });
});
