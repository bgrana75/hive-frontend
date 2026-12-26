// @vitest-environment jsdom
import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";

import { renderWithIntl } from "@/test/render";

import { POST_VIEW_ATTRIBUTE, POST_VIEW_STORAGE_KEY, postViewOf, postViewScript } from "./post-view";
import { PostViewSwitch, PostViewSync } from "./post-view-switch";

const html = () => document.documentElement;

afterEach(() => {
  window.localStorage.clear();
  html().removeAttribute(POST_VIEW_ATTRIBUTE);
});

describe("postViewOf", () => {
  it("reads a stored view and falls back to the card for anything else", () => {
    expect(postViewOf("compact")).toBe("compact");
    expect(postViewOf("card")).toBe("card");
    expect(postViewOf(null)).toBe("card");
    expect(postViewOf("list")).toBe("card");
  });
});

describe("postViewScript (before the first paint)", () => {
  const run = () => new Function(postViewScript())();

  it("marks <html> for a stored compact view", () => {
    window.localStorage.setItem(POST_VIEW_STORAGE_KEY, "compact");
    run();
    expect(html().getAttribute(POST_VIEW_ATTRIBUTE)).toBe("compact");
  });

  it("leaves <html> alone for the card, nothing stored, or a foreign value", () => {
    for (const stored of ["card", null, "<script>"]) {
      if (stored === null) window.localStorage.removeItem(POST_VIEW_STORAGE_KEY);
      else window.localStorage.setItem(POST_VIEW_STORAGE_KEY, stored);
      run();
      expect(html().hasAttribute(POST_VIEW_ATTRIBUTE)).toBe(false);
    }
  });
});

describe("PostViewSwitch", () => {
  it("applies and remembers the choice on this device", async () => {
    const user = userEvent.setup();
    renderWithIntl(<PostViewSwitch />);
    const card = screen.getByRole("button", { name: "Card" });
    const compact = screen.getByRole("button", { name: "Compact" });
    expect(card.getAttribute("aria-pressed")).toBe("true");

    await user.click(compact);
    expect(window.localStorage.getItem(POST_VIEW_STORAGE_KEY)).toBe("compact");
    expect(html().getAttribute(POST_VIEW_ATTRIBUTE)).toBe("compact");
    expect(compact.getAttribute("aria-pressed")).toBe("true");

    await user.click(card);
    expect(window.localStorage.getItem(POST_VIEW_STORAGE_KEY)).toBe("card");
    expect(html().hasAttribute(POST_VIEW_ATTRIBUTE)).toBe(false);
  });

  it("follows a choice made in another tab", async () => {
    renderWithIntl(<PostViewSwitch />);
    window.localStorage.setItem(POST_VIEW_STORAGE_KEY, "compact");
    await act(async () => {
      window.dispatchEvent(new StorageEvent("storage", { key: POST_VIEW_STORAGE_KEY, newValue: "compact" }));
    });
    expect(html().getAttribute(POST_VIEW_ATTRIBUTE)).toBe("compact");
    expect(screen.getByRole("button", { name: "Compact" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("puts the stored view back after hydration if <html> lost it", () => {
    window.localStorage.setItem(POST_VIEW_STORAGE_KEY, "compact");
    renderWithIntl(<PostViewSync />);
    expect(html().getAttribute(POST_VIEW_ATTRIBUTE)).toBe("compact");
  });
});
