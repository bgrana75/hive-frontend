// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderWithApp } from "@/test/app-providers";

import { RememberedPlace } from "./remembered-place";

const router = vi.hoisted(() => ({ bfcacheId: "visit-1", refresh: () => {}, replace: () => {} }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/domain/session/session.actions", () => ({}));
vi.mock("@/domain/signing/posting.actions", () => ({ signPosting: vi.fn(), recordPosting: vi.fn() }));
vi.mock("@/chain", async () => (await import("@/test/chain-mock")).chainMock);

const scrollTo = vi.fn();
function scrollWindow(y: number) {
  Object.defineProperty(window, "scrollY", { value: y, configurable: true });
  window.dispatchEvent(new Event("scroll"));
}

/** A results page as the search page renders it: the cards, then the place. */
function Results() {
  const cards = ["needle in the hay", "another needle"].map((title) => <article key={title}>{title}</article>);
  return (
    <main>
      {cards}
      <RememberedPlace listKey="search" />
    </main>
  );
}

beforeEach(() => {
  router.bfcacheId = "visit-1";
  scrollTo.mockReset();
  window.scrollTo = scrollTo as unknown as typeof window.scrollTo;
  scrollWindow(0);
});

describe("RememberedPlace (search results)", () => {
  it("back to the same history entry, after the page was dropped or reloaded: lands where the reader left", async () => {
    const first = await renderWithApp(<Results />);
    scrollWindow(1800);
    first.unmount();
    scrollWindow(0);
    await renderWithApp(<Results />);
    expect(scrollTo).toHaveBeenCalledWith({ top: 1800, behavior: "instant" });
  });

  it("a new visit (a link, another page or tab of results) starts at the top", async () => {
    const first = await renderWithApp(<Results />);
    scrollWindow(1800);
    first.unmount();
    window.history.pushState(null, "", "/search?q=needle&page=2");
    await renderWithApp(<Results />);
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("writes the place only: no query and no results in the tab's storage", async () => {
    const first = await renderWithApp(<Results />);
    scrollWindow(1800);
    first.unmount();
    const stored = Object.keys(window.sessionStorage).map((key) => `${key}=${window.sessionStorage.getItem(key)}`);
    expect(stored.some((entry) => entry.includes("place:search"))).toBe(true);
    expect(stored.join("\n")).not.toMatch(/needle/);
  });
});
