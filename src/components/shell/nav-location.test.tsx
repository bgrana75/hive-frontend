// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";

import { renderWithIntl } from "@/test/render";
import { describe, expect, it, vi } from "vitest";

import { PageLayout } from "./page-layout";
import { NavSection, sectionLocation, useNavPathname } from "./nav-location";

const pathname = vi.hoisted(() => ({ current: "/@alice/re-peak-snaps-x1" }));
vi.mock("next/navigation", () => ({ usePathname: () => pathname.current }));

function Where() {
  return <p>{useNavPathname()}</p>;
}

describe("useNavPathname", () => {
  it("is the URL's pathname, or the home of the page's NavSection while it is mounted", () => {
    const { rerender } = render(<Where />);
    expect(screen.getByText("/@alice/re-peak-snaps-x1")).toBeTruthy();
    act(() => rerender(<><NavSection section="snaps" /><Where /></>));
    expect(screen.getByText("/snaps")).toBeTruthy();
    act(() => rerender(<><NavSection section="videos" /><Where /></>));
    expect(screen.getByText("/videos")).toBeTruthy();
    act(() => rerender(<Where />));
    expect(screen.getByText("/@alice/re-peak-snaps-x1")).toBeTruthy();
  });

  it("leaves Posts, the default, to the URL", () => {
    expect(sectionLocation("posts")).toBeNull();
    expect(sectionLocation("snaps")).toBe("/snaps");
    expect(sectionLocation("videos")).toBe("/videos");
    render(<><NavSection section="posts" /><Where /></>);
    expect(screen.getByText("/@alice/re-peak-snaps-x1")).toBeTruthy();
  });

  it("follows the section a PageLayout names (the Videos and Snaps pages, the dev pages)", () => {
    const { unmount } = renderWithIntl(<><PageLayout section="videos">{null}</PageLayout><Where /></>);
    expect(screen.getByText("/videos")).toBeTruthy();
    unmount();
    renderWithIntl(<><PageLayout>{null}</PageLayout><Where /></>);
    expect(screen.getByText("/@alice/re-peak-snaps-x1")).toBeTruthy();
  });

  it("leaves out the locale segment, as the prerendered shell sees it under the proxy's rewrite", () => {
    pathname.current = "/pt-BR/videos/shorts";
    render(<Where />);
    expect(screen.getByText("/videos/shorts")).toBeTruthy();
    pathname.current = "/@alice/re-peak-snaps-x1";
  });
});
