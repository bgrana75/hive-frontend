// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { beginNavigation } from "@/lib/pending-navigation";

import { QueryBoundary } from "./query-boundary";

const url = vi.hoisted(() => ({ pathname: "/", search: "" }));
vi.mock("next/navigation", () => ({
  usePathname: () => url.pathname,
  useSearchParams: () => new URLSearchParams(url.search),
}));

afterEach(() => {
  cleanup();
  url.pathname = "/";
  url.search = "";
});

let mounts = 0;
function Feed({ name }: { name: string }) {
  useEffect(() => {
    mounts += 1;
  }, []);
  return <p>{name}</p>;
}

function page() {
  return (
    <QueryBoundary params={["sort"]} fallback={<p>skeleton</p>}>
      <Feed name={`feed ${url.search || "hot"}`} />
    </QueryBoundary>
  );
}

const visible = (text: string) => {
  const node = screen.queryByText(text);
  return node !== null && node.closest(".hidden") === null;
};

describe("QueryBoundary", () => {
  it("starts its content over when one of its params changes, and keeps it for any other query", () => {
    mounts = 0;
    const view = render(page());
    expect(mounts).toBe(1);
    url.search = "ref=x";
    view.rerender(page());
    expect(mounts).toBe(1);
    url.search = "sort=new";
    view.rerender(page());
    expect(mounts).toBe(2);
  });

  it("shows the skeleton at once while a navigation to its page with another choice is pending, the old content kept mounted", () => {
    mounts = 0;
    const view = render(page());
    let end = () => {};
    act(() => {
      end = beginNavigation("/?sort=new");
    });
    expect(visible("skeleton")).toBe(true);
    expect(visible("feed hot")).toBe(false);
    expect(screen.getByText("feed hot")).toBeTruthy();
    expect(mounts).toBe(1);
    act(() => end());
    expect(visible("feed hot")).toBe(true);
    expect(visible("skeleton")).toBe(false);
    view.unmount();
  });

  it("ignores a pending navigation to another page or to the same choice", () => {
    render(page());
    const ends: (() => void)[] = [];
    act(() => {
      ends.push(beginNavigation("/communities?sort=new"));
      ends.push(beginNavigation("/?ref=x"));
    });
    expect(visible("feed hot")).toBe(true);
    expect(visible("skeleton")).toBe(false);
    act(() => ends.forEach((end) => end()));
  });

  it("stays as it was while another page is shown (kept hidden for back / forward)", () => {
    mounts = 0;
    const view = render(page());
    url.pathname = "/@alice/post";
    url.search = "sort=old";
    view.rerender(page());
    expect(mounts).toBe(1);
    url.pathname = "/";
    url.search = "";
    view.rerender(page());
    expect(mounts).toBe(1);
  });
});
