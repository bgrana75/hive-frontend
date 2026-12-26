// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { act, useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { arrivalDelay, MOTION } from "@/lib/motion";

import { arrivingKeys, useArrivals } from "./use-arrivals";

const animate = vi.fn();

beforeEach(() => {
  animate.mockReset();
  Element.prototype.animate = function (this: Element, ...args: unknown[]) {
    animate(this.getAttribute("data-arrival"), ...args);
    return {} as Animation;
  } as Element["animate"];
  window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
});

afterEach(() => {
  delete (Element.prototype as Partial<Element>).animate;
});

function List({ keys, restored = false }: { keys: string[]; restored?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useArrivals(ref, keys, restored);
  return (
    <div ref={ref}>
      {keys.map((key) => (
        <div key={key} data-arrival={key}>
          {key}
        </div>
      ))}
    </div>
  );
}

const arrived = () => animate.mock.calls.map(([key]) => key);

describe("arrivingKeys", () => {
  it("only keys not seen arrive, and none in a restored list", () => {
    expect(arrivingKeys(new Set(["a", "b"]), ["a", "b", "c"], false)).toEqual(["c"]);
    expect(arrivingKeys(new Set(["a"]), ["a", "b"], true)).toEqual([]);
  });
});

describe("arrivalDelay", () => {
  it("steps briefly and caps the whole stagger", () => {
    expect(arrivalDelay(0)).toBe(0);
    expect(arrivalDelay(1)).toBe(MOTION.arrive.step);
    expect(arrivalDelay(50)).toBe(MOTION.arrive.maxDelay);
    expect(MOTION.arrive.maxDelay).toBeLessThanOrEqual(200);
  });
});

describe("useArrivals", () => {
  it("a list first rendered in the browser (a new tab's first page) arrives, staggered", () => {
    render(<List keys={["a", "b", "c"]} />);
    expect(arrived()).toEqual(["a", "b", "c"]);
    expect(animate.mock.calls.map(([, , timing]) => (timing as { delay: number }).delay)).toEqual([0, arrivalDelay(1), arrivalDelay(2)]);
  });

  it("Load more: only the appended cards arrive", () => {
    const { rerender } = render(<List keys={["a", "b"]} />);
    animate.mockReset();
    rerender(<List keys={["a", "b", "c", "d"]} />);
    expect(arrived()).toEqual(["c", "d"]);
  });

  it("a list shown from memory (going back) appears at once", () => {
    render(<List keys={["a", "b", "c"]} restored />);
    expect(animate).not.toHaveBeenCalled();
  });

  it("the server's HTML hydrating does not arrive (no flash, no later largest paint)", async () => {
    const container = document.createElement("div");
    container.innerHTML = renderToString(<List keys={["a", "b"]} />);
    document.body.append(container);
    await act(async () => {
      hydrateRoot(container, <List keys={["a", "b"]} />);
    });
    expect(animate).not.toHaveBeenCalled();
    container.remove();
  });
});
