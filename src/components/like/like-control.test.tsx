// @vitest-environment jsdom
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { renderWithIntl } from "@/test/render";

import { LikeControl } from "./like-control";

/** The heart and its count: two targets, each with its own name; the count opens who liked. */

describe("LikeControl", () => {
  it("the heart is a toggle named Like, the count a separate button naming the count", () => {
    const { rerender } = renderWithIntl(<LikeControl liked={false} count={86} likersPanel={<p>list</p>} />);
    const group = screen.getByRole("group", { name: "Likes" });
    const heart = within(group).getByRole("button", { name: "Like" });
    expect(heart.getAttribute("aria-pressed")).toBe("false");
    const count = within(group).getByRole("button", { name: "86 likes. Show who liked" });
    expect(count.getAttribute("aria-haspopup")).toBe("dialog");
    expect(count.textContent).toBe("86");

    rerender(<LikeControl liked count={87} likersPanel={<p>list</p>} />);
    expect(screen.getByRole("button", { name: "Like" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("group", { name: "Likes" }).hasAttribute("data-active")).toBe(true);
  });

  it("the heart toggles; the count opens the list and does not like", async () => {
    const onToggle = vi.fn();
    const onLikersOpenChange = vi.fn();
    renderWithIntl(<LikeControl liked={false} count={1} onToggle={onToggle} likersPanel={<p>list</p>} onLikersOpenChange={onLikersOpenChange} />);
    await userEvent.click(screen.getByRole("button", { name: "Like" }));
    expect(onToggle).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole("button", { name: "1 like. Show who liked" }));
    expect(onLikersOpenChange).toHaveBeenCalledWith(true);
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it("the heart ignores clicks while pending but stays focusable and busy; the count still works", async () => {
    const onToggle = vi.fn();
    const onLikersOpenChange = vi.fn();
    renderWithIntl(<LikeControl liked count={1} pending onToggle={onToggle} likersPanel={<p>list</p>} onLikersOpenChange={onLikersOpenChange} />);
    const heart = screen.getByRole("button", { name: "Like" });
    await userEvent.click(heart);
    expect(onToggle).not.toHaveBeenCalled();
    expect(heart.getAttribute("aria-busy")).toBe("true");
    heart.focus();
    expect(document.activeElement).toBe(heart);
    await userEvent.click(screen.getByRole("button", { name: /Show who liked/ }));
    expect(onLikersOpenChange).toHaveBeenCalledWith(true);
  });

  it("shows large counts compactly and zero as 0", () => {
    const { rerender } = renderWithIntl(<LikeControl liked={false} count={1234} likersPanel={<p>list</p>} />);
    expect(screen.getByRole("button", { name: "1,234 likes. Show who liked" }).textContent).toBe("1.2K");
    rerender(<LikeControl liked={false} count={0} likersPanel={<p>list</p>} />);
    expect(screen.getByRole("button", { name: "No likes yet. Show who liked" }).textContent).toBe("0");
  });
});
