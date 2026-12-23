// @vitest-environment jsdom
import { fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { renderWithIntl } from "@/test/render";

import { BackLink } from "./back-link";

const router = vi.hoisted(() => ({ back: vi.fn(), push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/@erikah/p-1" }));

type Entry = { key: string; index: number; url: string | null };
/** A Navigation API stand-in: `urls` are this origin's entries, the last one current unless `current` says. */
function stubNavigation(urls: string[], current = urls.length - 1) {
  const entries: Entry[] = urls.map((url, index) => ({ key: `k${index}`, index, url: new URL(url, window.location.href).href }));
  const traverseTo = vi.fn();
  Object.defineProperty(window, "navigation", {
    configurable: true,
    value: { currentEntry: entries[current], entries: () => entries, traverseTo },
  });
  return { traverseTo };
}

afterEach(() => {
  Reflect.deleteProperty(window, "navigation");
  router.back.mockReset();
});

/** Clicks the visible-on-phones arrow (both render; CSS shows one) and says whether the link was followed. */
function press(): boolean {
  const link = screen.getAllByRole("button", { name: "Back" })[0];
  return fireEvent.click(link);
}

describe("BackLink", () => {
  it("is a link to the parent (the shared Button look), named Back, with the label shown from sm", () => {
    renderWithIntl(<BackLink parent="/c/hive-194913" />);
    const links = screen.getAllByRole("button", { name: "Back" });
    expect(links).toHaveLength(2);
    for (const link of links) expect(link.getAttribute("href")).toBe("/c/hive-194913");
  });

  it("goes back in history when the previous entry is a page of this site", () => {
    stubNavigation(["/", "/@erikah/p-1"]);
    renderWithIntl(<BackLink parent="/c/hive-194913" />);
    expect(press()).toBe(false);
    expect(router.back).toHaveBeenCalledTimes(1);
  });

  it("skips entries of the same page (a #comments jump) and traverses to the page before", () => {
    const { traverseTo } = stubNavigation(["/snaps", "/@erikah/p-1", "/@erikah/p-1#comments"]);
    renderWithIntl(<BackLink parent="/snaps" />);
    expect(press()).toBe(false);
    expect(traverseTo).toHaveBeenCalledWith("k0");
    expect(router.back).not.toHaveBeenCalled();
  });

  it("follows the link to the parent when the page was opened first in this tab (shared link, new tab)", () => {
    stubNavigation(["/@erikah/p-1"]);
    renderWithIntl(<BackLink parent="/c/hive-194913" />);
    expect(press()).toBe(true);
    expect(router.back).not.toHaveBeenCalled();
  });

  it("without the Navigation API, follows the link unless it saw a client navigation into this page", () => {
    renderWithIntl(<BackLink parent="/" />);
    expect(press()).toBe(true);
    expect(router.back).not.toHaveBeenCalled();
  });

  it("leaves a modified click (new tab) to the browser", () => {
    stubNavigation(["/", "/@erikah/p-1"]);
    renderWithIntl(<BackLink parent="/" />);
    const link = screen.getAllByRole("button", { name: "Back" })[0];
    fireEvent.click(link, { metaKey: true });
    expect(router.back).not.toHaveBeenCalled();
  });
});
