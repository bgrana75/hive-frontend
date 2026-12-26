// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { KEYFRAMES } from "@/lib/motion";
import { renderWithIntl } from "@/test/render";

import { LikeControl } from "./like-control";

/** The heart's motion: played at the reader's press (the optimistic state), never for the server's state or a rollback. */

const animate = vi.fn();
let reduced = false;

beforeEach(() => {
  animate.mockReset();
  reduced = false;
  Element.prototype.animate = animate as unknown as Element["animate"];
  window.matchMedia = ((query: string) => ({ matches: query.includes("reduce") && reduced, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
});

afterEach(() => {
  delete (Element.prototype as Partial<Element>).animate;
});

const framesPlayed = () => animate.mock.calls.map(([frames]) => frames);

describe("LikeControl motion", () => {
  it("a like pressed: the heart pops, the burst plays and the count rolls up", () => {
    const { rerender } = renderWithIntl(<LikeControl liked={false} count={86} taps={0} likersPanel={<p>list</p>} />);
    expect(animate).not.toHaveBeenCalled();
    rerender(<LikeControl liked count={87} taps={1} likersPanel={<p>list</p>} />);
    expect(framesPlayed()).toContain(KEYFRAMES.pop);
    expect(framesPlayed()).toContain(KEYFRAMES.burstRing);
    expect(framesPlayed()).toContain(KEYFRAMES.burstParticles);
    expect(framesPlayed()).toContain(KEYFRAMES.rollUp);
    expect(screen.getByRole("button", { name: "87 likes. Show who liked" }).textContent).toBe("87");
  });

  it("an unlike rolls the count down without a burst", () => {
    const { rerender } = renderWithIntl(<LikeControl liked count={87} taps={1} likersPanel={<p>list</p>} />);
    rerender(<LikeControl liked={false} count={86} taps={2} likersPanel={<p>list</p>} />);
    expect(framesPlayed()).toContain(KEYFRAMES.rollDown);
    expect(framesPlayed()).not.toContain(KEYFRAMES.pop);
    expect(framesPlayed()).not.toContain(KEYFRAMES.burstRing);
  });

  it("the server's state and a rollback change the heart without motion", () => {
    const { rerender } = renderWithIntl(<LikeControl liked={false} count={86} taps={0} likersPanel={<p>list</p>} />);
    rerender(<LikeControl liked count={90} taps={0} likersPanel={<p>list</p>} />);
    expect(animate).not.toHaveBeenCalled();
    rerender(<LikeControl liked={false} count={86} taps={1} likersPanel={<p>list</p>} />);
    animate.mockReset();
    // The press above was an unlike; a failed one rolls back to liked without a press.
    rerender(<LikeControl liked count={87} taps={1} likersPanel={<p>list</p>} />);
    expect(animate).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Like" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("under reduced motion nothing moves; the state still changes", () => {
    reduced = true;
    const { rerender } = renderWithIntl(<LikeControl liked={false} count={86} taps={0} likersPanel={<p>list</p>} />);
    rerender(<LikeControl liked count={87} taps={1} likersPanel={<p>list</p>} />);
    expect(animate).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Like" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "87 likes. Show who liked" }).textContent).toBe("87");
  });
});
