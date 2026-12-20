// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { renderWithIntl } from "@/test/render";

import { LikeButton } from "./like-button";

describe("LikeButton", () => {
  it("names itself Like with the count and reflects the liked state in aria-pressed", () => {
    const { rerender } = renderWithIntl(<LikeButton liked={false} count={86} />);
    const button = screen.getByRole("button", { name: "Like 86" });
    expect(button.getAttribute("aria-pressed")).toBe("false");

    rerender(<LikeButton liked count={87} />);
    expect(screen.getByRole("button", { name: "Like 87" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("calls onToggle when clicked", async () => {
    const onToggle = vi.fn();
    renderWithIntl(<LikeButton liked={false} count={1} onToggle={onToggle} />);
    await userEvent.click(screen.getByRole("button"));
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it("ignores clicks while pending but stays focusable and busy", async () => {
    const onToggle = vi.fn();
    renderWithIntl(<LikeButton liked count={1} pending onToggle={onToggle} />);
    const button = screen.getByRole("button");
    await userEvent.click(button);
    expect(onToggle).not.toHaveBeenCalled();
    expect(button.getAttribute("aria-busy")).toBe("true");
    button.focus();
    expect(document.activeElement).toBe(button);
  });

  it("shows large counts compactly", () => {
    renderWithIntl(<LikeButton liked={false} count={1234} />);
    expect(screen.getByRole("button", { name: "Like 1.2K" })).toBeTruthy();
  });
});
