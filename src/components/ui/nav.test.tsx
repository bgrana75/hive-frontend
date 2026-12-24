// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { pendingNavigations } from "@/lib/pending-navigation";

import { PopularIcon } from "./icons";
import { LinkTabs, NavList, NavListItem } from "./nav";

// next/link stand-in: a plain anchor whose `useLinkStatus` is pending while `link.pending` names its href
// (Next.js keeps it pending from the press until the new page is shown).
const link = vi.hoisted(() => ({ pending: null as string | null }));
vi.mock("next/link", async () => {
  const { createContext, useContext } = await import("react");
  const Href = createContext<string | null>(null);
  return {
    default: ({ href, children, ...props }: { href: string; children: React.ReactNode; scroll?: boolean; prefetch?: boolean }) => (
      <Href.Provider value={href}>
        <a href={href} onClick={(props as { onClick?: () => void }).onClick} className={(props as { className?: string }).className} aria-current={(props as { "aria-current"?: "page" })["aria-current"]}>
          {children}
        </a>
      </Href.Provider>
    ),
    useLinkStatus: () => ({ pending: useContext(Href) === link.pending }),
  };
});

afterEach(() => {
  cleanup();
  link.pending = null;
});

const TABS = [
  { value: "hot", href: "/", label: "Hot" },
  { value: "new", href: "/?sort=new", label: "New" },
] as const;

function tabs(current: "hot" | "new" | null, onSelect?: (value: "hot" | "new") => void) {
  return <LinkTabs label="Sort" tabs={TABS} current={current} onSelect={onSelect} />;
}

const marker = (name: string) => screen.getByRole("link", { name }).querySelector("[data-slot=link-pending]");

describe("LinkTabs", () => {
  it("renders links in a labelled nav, the current one marked as the page", () => {
    render(tabs("hot"));
    expect(screen.getByRole("navigation", { name: "Sort" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Hot" }).getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("link", { name: "New" }).getAttribute("aria-current")).toBeNull();
    expect(screen.getByRole("link", { name: "New" }).getAttribute("href")).toBe("/?sort=new");
  });

  it("selects nothing while the page does not know the current choice", () => {
    render(tabs(null));
    expect(screen.queryAllByRole("link").filter((a) => a.getAttribute("aria-current"))).toHaveLength(0);
  });

  it("marks the pressed tab pending and reports its href to the shell until its page is shown", () => {
    const view = render(tabs("hot"));
    expect(marker("New")?.hasAttribute("data-pending")).toBe(false);
    link.pending = "/?sort=new";
    view.rerender(tabs("hot"));
    expect(marker("New")?.hasAttribute("data-pending")).toBe(true);
    expect(marker("Hot")?.hasAttribute("data-pending")).toBe(false);
    expect(pendingNavigations()).toEqual(["/?sort=new"]);
    // The pressed tab looks current at once, the old one steps back (CSS on the markers).
    expect(screen.getByRole("link", { name: "New" }).className).toContain("has-[[data-pending]]:");
    expect(screen.getByRole("link", { name: "Hot" }).className).toContain("group-has-[[data-pending]]/nav:aria-[current=page]:not-has-[[data-pending]]:");
    link.pending = null;
    view.rerender(tabs("new"));
    expect(marker("New")?.hasAttribute("data-pending")).toBe(false);
    expect(pendingNavigations()).toEqual([]);
  });

  it("calls onSelect instead of navigating when given one", () => {
    const onSelect = vi.fn();
    render(tabs("hot", onSelect));
    const followed = fireEvent.click(screen.getByRole("link", { name: "New" }));
    expect(followed).toBe(false);
    expect(onSelect).toHaveBeenCalledWith("new");
  });
});

describe("NavListItem", () => {
  it("has the same pending marker as every shared link", () => {
    const item = () => (
      <NavList label="Main">
        <NavListItem href="/communities" icon={PopularIcon}>
          Communities
        </NavListItem>
      </NavList>
    );
    const view = render(item());
    link.pending = "/communities";
    act(() => view.rerender(item()));
    expect(marker("Communities")?.hasAttribute("data-pending")).toBe(true);
    expect(pendingNavigations()).toEqual(["/communities"]);
  });
});
