// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";

import { NavList } from "@/components/ui/nav";
import { toCommunityRef } from "@/domain/community/community";
import { renderWithIntl } from "@/test/render";

import { JoinedCommunitiesNavView, NAV_JOINED_OPEN_KEY, NAV_JOINED_PREVIEW } from "./joined-communities";

const joined = Array.from({ length: 8 }, (_, index) => ({ ...toCommunityRef(`hive-10000${index}`, `Community ${index + 1}`), subscribers: 100 }));

function renderNav(pathname: string | null = null) {
  return renderWithIntl(
    <NavList label="Browse">
      <JoinedCommunitiesNavView communities={joined} pathname={pathname} />
    </NavList>,
  );
}

const listed = () => screen.queryAllByRole("link").map((link) => link.getAttribute("href"));

afterEach(() => window.localStorage.clear());

describe("Your communities in the left navigation", () => {
  it("lists the first few with Show all, which opens the rest in place and folds them back", async () => {
    const user = userEvent.setup();
    renderNav();
    expect(listed()).toHaveLength(NAV_JOINED_PREVIEW);
    await user.click(screen.getByRole("button", { name: "Show all (8)" }));
    expect(listed()).toHaveLength(8);
    await user.click(screen.getByRole("button", { name: "Show fewer" }));
    expect(listed()).toHaveLength(NAV_JOINED_PREVIEW);
  });

  it("keeps the current community listed when it is past the first few", () => {
    renderNav(joined[7].url);
    expect(listed()).toEqual([...joined.slice(0, NAV_JOINED_PREVIEW), joined[7]].map((community) => community.url));
  });

  it("folds away from its heading, and stays folded on this device", async () => {
    const user = userEvent.setup();
    const { unmount } = renderNav();
    const toggle = screen.getByRole("button", { name: "Your communities" });
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    await user.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(listed()).toHaveLength(0);
    expect(window.localStorage.getItem(NAV_JOINED_OPEN_KEY)).toBe("0");

    unmount();
    renderNav();
    expect(screen.getByRole("button", { name: "Your communities" }).getAttribute("aria-expanded")).toBe("false");
    expect(listed()).toHaveLength(0);
  });
});
