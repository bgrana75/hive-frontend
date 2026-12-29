// @vitest-environment jsdom
import { fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { renderWithIntl } from "@/test/render";

import { ImageCarousel, stepWithin } from "./image-carousel";

const images = ["one", "two", "three", "four"].map((name) => `https://images.hive.blog/p/${name}`);

const position = () => document.querySelector('[data-slot="image-carousel-position"]')?.textContent;
/** Pictures actually loading (an <img> mounted). */
const loaded = () => document.querySelectorAll('[data-slot="image-carousel"] img').length;

describe("ImageCarousel", () => {
  it("shows the position, and moves with its arrow buttons without leaving the page", async () => {
    const onShow = vi.fn();
    renderWithIntl(<ImageCarousel images={images} alt="A post" onShow={onShow} />);
    expect(position()).toBe("1 / 4");
    // No previous at the first picture; the arrows are buttons, never links.
    expect(screen.queryByRole("button", { name: "Previous picture" })).toBeNull();
    expect(document.querySelector('[data-slot="image-carousel"] a')).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Next picture" }));
    expect(position()).toBe("2 / 4");
    expect(onShow).toHaveBeenLastCalledWith(2);
    await userEvent.click(screen.getByRole("button", { name: "Previous picture" }));
    expect(position()).toBe("1 / 4");
    expect(onShow).toHaveBeenLastCalledWith(1);
  });

  it("loads only the shown picture and the next, one more as each is reached", async () => {
    renderWithIntl(<ImageCarousel images={images} alt="A post" />);
    expect(loaded()).toBe(2);
    await userEvent.click(screen.getByRole("button", { name: "Next picture" }));
    expect(loaded()).toBe(3);
  });

  it("moves with the arrow keys when focused, and stops at the ends", async () => {
    renderWithIntl(<ImageCarousel images={images} alt="A post" />);
    screen.getByRole("region", { name: "Pictures" }).focus();
    await userEvent.keyboard("{ArrowRight}{ArrowRight}{ArrowRight}{ArrowRight}");
    expect(position()).toBe("4 / 4");
    expect(screen.queryByRole("button", { name: "Next picture" })).toBeNull();
    await userEvent.keyboard("{ArrowLeft}");
    expect(position()).toBe("3 / 4");
  });

  it("follows a sideways swipe on touch, and ignores a vertical one", () => {
    renderWithIntl(<ImageCarousel images={images} alt="A post" />);
    const track = document.querySelector('[data-slot="image-carousel"] > div') as HTMLElement;
    const swipe = (dx: number, dy: number) => {
      fireEvent.pointerDown(track, { pointerType: "touch", isPrimary: true, clientX: 200, clientY: 100 });
      fireEvent.pointerMove(track, { pointerType: "touch", clientX: 200 + dx, clientY: 100 + dy });
      fireEvent.pointerUp(track, { pointerType: "touch", clientX: 200 + dx, clientY: 100 + dy });
    };
    swipe(-120, 5);
    expect(position()).toBe("2 / 4");
    swipe(10, -150);
    expect(position()).toBe("2 / 4");
    swipe(120, 0);
    expect(position()).toBe("1 / 4");
  });

  it("keeps a step within the gallery", () => {
    expect(stepWithin(0, -1, 3)).toBe(0);
    expect(stepWithin(2, 1, 3)).toBe(2);
    expect(stepWithin(1, 1, 3)).toBe(2);
  });
});
