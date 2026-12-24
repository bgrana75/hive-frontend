// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { NavLocation, useNavPathname } from "./nav-location";

const pathname = vi.hoisted(() => ({ current: "/@alice/re-peak-snaps-x1" }));
vi.mock("next/navigation", () => ({ usePathname: () => pathname.current }));

function Where() {
  return <p>{useNavPathname()}</p>;
}

describe("useNavPathname", () => {
  it("is the URL's pathname, or the page's NavLocation while it is mounted", () => {
    const { rerender } = render(<Where />);
    expect(screen.getByText("/@alice/re-peak-snaps-x1")).toBeTruthy();
    act(() => rerender(<><NavLocation path="/snaps" /><Where /></>));
    expect(screen.getByText("/snaps")).toBeTruthy();
    act(() => rerender(<Where />));
    expect(screen.getByText("/@alice/re-peak-snaps-x1")).toBeTruthy();
  });

  it("leaves out the locale segment, as the prerendered shell sees it under the proxy's rewrite", () => {
    pathname.current = "/pt-BR/videos/shorts";
    render(<Where />);
    expect(screen.getByText("/videos/shorts")).toBeTruthy();
    pathname.current = "/@alice/re-peak-snaps-x1";
  });
});
