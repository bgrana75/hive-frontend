// @vitest-environment jsdom
import { fireEvent, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { renderWithIntl } from "@/test/render";

import { ClampedContent, isCut } from "./clamped-content";

describe("isCut", () => {
  it("is true only past a pixel of rounding", () => {
    expect(isCut(201, 200)).toBe(false);
    expect(isCut(202, 200)).toBe(true);
    expect(isCut(120, 200)).toBe(false);
  });
});

describe("ClampedContent, description (by height)", () => {
  afterEach(() => vi.restoreAllMocks());

  it("cuts by height with Show more, and opens whole", () => {
    vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(400);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(144);
    renderWithIntl(<ClampedContent><p>long</p></ClampedContent>);
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    expect(screen.getByRole("button", { name: "Show less" }).getAttribute("aria-expanded")).toBe("true");
  });
});

describe("ClampedContent, snap (by text only)", () => {
  // Each element's height comes from its data-h (jsdom has no layout); a snap body's lines are 20px.
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const height = Number(this.dataset.h ?? 0);
      return { height, width: 500, top: 0, left: 0, right: 500, bottom: height, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
    });
  });
  afterEach(() => vi.restoreAllMocks());

  const snap = (body: ReactNode) =>
    renderWithIntl(
      <ClampedContent size="snap">
        <div className="hive-content" style={{ lineHeight: "20px" }}>
          {body}
        </div>
      </ClampedContent>,
    );

  it("never cuts one line of text with a tall picture", () => {
    snap(
      <p data-h="532">
        Morning ride {/* eslint-disable-next-line @next/next/no-img-element -- the renderer's own <img>, as it writes it */}
        <img data-h="512" alt="" src="/a.jpg" />
      </p>,
    );
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("cuts long text at ten lines and keeps the picture whole and visible", () => {
    snap(
      <>
        <p data-h="120" data-testid="p1">one</p>
        <p data-h="120" data-testid="p2">two</p>
        <p data-h="60" data-testid="p3">three</p>
        <p data-h="400" data-testid="picture">
          {/* eslint-disable-next-line @next/next/no-img-element -- the renderer's own <img>, as it writes it */}
          <img data-h="400" alt="" src="/b.jpg" />
        </p>
      </>,
    );
    const button = screen.getByRole("button", { name: "Show more" });
    expect(screen.getByTestId("p1").style.display).toBe("");
    expect(screen.getByTestId("p2").style.maxHeight).toBe("80px");
    expect(screen.getByTestId("p3").style.display).toBe("none");
    const picture = screen.getByTestId("picture");
    expect(picture.style.display).toBe("");
    expect(picture.style.maxHeight).toBe("");
    fireEvent.click(button);
    expect(screen.getByTestId("p2").style.maxHeight).toBe("");
    expect(screen.getByTestId("p3").style.display).toBe("");
  });
});
