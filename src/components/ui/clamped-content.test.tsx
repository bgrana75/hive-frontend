// @vitest-environment jsdom
import { fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { renderWithIntl } from "@/test/render";

import { ClampedContent, isCut } from "./clamped-content";

describe("isCut", () => {
  it("is true only past a pixel of rounding", () => {
    expect(isCut(201, 200)).toBe(false);
    expect(isCut(202, 200)).toBe(true);
    expect(isCut(120, 200)).toBe(false);
  });
});

describe("ClampedContent", () => {
  afterEach(() => vi.restoreAllMocks());

  const heights = (scroll: number, client: number) => {
    vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(scroll);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(client);
  };

  it("cuts a long snap at ten lines with Show more, and opens it whole", () => {
    heights(400, 200);
    renderWithIntl(<ClampedContent size="snap"><p>long</p></ClampedContent>);
    const button = screen.getByRole("button", { name: "Show more" });
    const box = document.getElementById(button.getAttribute("aria-controls") ?? "");
    expect(box?.className).toContain("max-h-50");
    fireEvent.click(button);
    expect(screen.getByRole("button", { name: "Show less" }).getAttribute("aria-expanded")).toBe("true");
    expect(box?.className).not.toContain("max-h-50");
  });

  it("shows no button when everything fits", () => {
    heights(120, 200);
    renderWithIntl(<ClampedContent size="snap"><p>short</p></ClampedContent>);
    expect(screen.queryByRole("button")).toBeNull();
  });
});
