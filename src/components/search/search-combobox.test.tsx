// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { renderWithIntl } from "@/test/render";

const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import { SearchCombobox } from "./search-combobox";

const suggestions = {
  communities: [{ name: "hive-194913", title: "Photography Lovers", url: "/c/hive-194913", avatarUrl: "a", subscribers: 26267 }],
  people: [{ name: "photoman", avatarUrl: "a", profileUrl: "/@photoman", displayName: "Photo Man", reputation: 50, about: null, followers: 10, recentPosts: 2 }],
  topics: [{ tag: "photography", url: "/t/photography", posts: 120 }],
};

const fetchMock = vi.fn(async () => new Response(JSON.stringify(suggestions), { status: 200, headers: { "content-type": "application/json" } }));

beforeEach(() => {
  router.push.mockClear();
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const box = () => screen.getByRole("combobox", { name: "Search" });

describe("SearchCombobox", () => {
  it("Enter searches the typed text on the results page", async () => {
    renderWithIntl(<SearchCombobox />);
    await userEvent.type(box(), "winter photos");
    fireEvent.submit(box().closest("form")!);
    expect(router.push).toHaveBeenCalledWith("/search?q=winter%20photos", { scroll: true });
  });

  it("a query that names a page goes straight there: @name, #tag, hive-NNN, a Hive link", async () => {
    renderWithIntl(<SearchCombobox />);
    for (const [typed, path] of [
      ["@Erikah", "/@erikah"],
      ["#Photography", "/t/photography"],
      ["hive-194913", "/c/hive-194913"],
      ["https://peakd.com/hive-1/@erikah/almost-winter", "/@erikah/almost-winter"],
    ]) {
      fireEvent.change(box(), { target: { value: typed } });
      fireEvent.submit(box().closest("form")!);
      expect(router.push).toHaveBeenLastCalledWith(path, { scroll: true });
    }
  });

  it("asks for suggestions after a pause, shows them in groups, and opens the chosen one", async () => {
    renderWithIntl(<SearchCombobox />);
    await userEvent.type(box(), "photo");
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(fetchMock.mock.calls[0]).toEqual(["/api/search/suggest?q=photo", expect.objectContaining({ signal: expect.any(AbortSignal) })]);
    expect(await screen.findByRole("option", { name: /Photography Lovers/ })).toBeTruthy();
    expect(screen.getByRole("option", { name: /@photoman/ })).toBeTruthy();
    expect(screen.getByRole("option", { name: /#photography/ })).toBeTruthy();
    expect(screen.getByRole("option", { name: /Search for “photo”/ })).toBeTruthy();
    await userEvent.click(screen.getByRole("option", { name: /@photoman/ }));
    expect(router.push).toHaveBeenCalledWith("/@photoman", { scroll: true });
  });

  it("asks nothing below the minimum length", async () => {
    renderWithIntl(<SearchCombobox />);
    await userEvent.type(box(), "p");
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
