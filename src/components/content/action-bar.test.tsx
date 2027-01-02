// @vitest-environment jsdom
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { renderWithIntl } from "@/test/render";

import { ActionBar } from "./action-bar";

function handlers() {
  return { tip: vi.fn(), share: vi.fn(), save: vi.fn(), reblog: vi.fn(), crossPost: vi.fn(), downvote: vi.fn(), upvote: vi.fn() };
}

function renderBar(
  variant: "card" | "snap" | "comment",
  on = handlers(),
  extra: { paidOut?: boolean; saved?: boolean; reblogged?: boolean; notInterested?: { on: boolean; onToggle: () => void } } = {},
) {
  renderWithIntl(
    <ActionBar
      variant={variant}
      like={{ liked: false, count: 3 }}
      replies={{ count: 2, onReply: vi.fn() }}
      vote={{ amount: "$1.00", count: 4, paidOut: extra.paidOut, onUpvote: on.upvote, onDownvote: on.downvote }}
      reblog={variant === "card" ? { reblogged: extra.reblogged ?? false, count: 1, onToggle: on.reblog } : null}
      crossPost={variant === "card" ? { onOpen: on.crossPost, dialog: null } : undefined}
      save={variant === "card" ? { saved: extra.saved ?? false, onToggle: on.save } : undefined}
      onTip={on.tip}
      onShare={on.share}
      notInterested={extra.notInterested}
    />,
  );
  return on;
}

/** The menu's items in order (plain and checkable). */
function itemNames(menu: HTMLElement) {
  return [...menu.querySelectorAll('[role="menuitem"], [role="menuitemcheckbox"]')].map((item) => item.textContent);
}

async function openMore() {
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "More actions" }));
  const menu = await screen.findByRole("menu");
  return { user, menu };
}

// jsdom has no layout (no ResizeObserver, no container queries): the row reads as 0 px wide, the
// narrowest case, so every secondary action and the down arrow must be reachable from More.
describe("ActionBar: the More menu", () => {
  it("keeps like, comments and the vote in the row, on one line", () => {
    renderBar("card");
    const row = screen.getByRole("group", { name: "Actions" });
    expect(within(row).getByRole("button", { name: /like/i })).toBeTruthy();
    expect(within(row).getByRole("button", { name: /2 comments/i })).toBeTruthy();
    expect(within(row).getByRole("button", { name: "Upvote with your Hive stake" })).toBeTruthy();
    expect(row.firstElementChild?.className).toContain("flex-nowrap");
  });

  it("offers every post action from More, Save and Reblog with their state, and each one works", async () => {
    const on = renderBar("card", handlers(), { saved: true });
    const { user, menu } = await openMore();
    const names = itemNames(menu);
    expect(names).toEqual(["Reblog", "Tip", "Save", "Share", "Cross-post to community", "Downvote with your Hive stake"]);
    expect(within(menu).getByRole("menuitemcheckbox", { name: "Save" }).getAttribute("aria-checked")).toBe("true");
    expect(within(menu).getByRole("menuitemcheckbox", { name: "Reblog" }).getAttribute("aria-checked")).toBe("false");

    for (const [name, handler] of [
      ["Reblog", on.reblog],
      ["Tip", on.tip],
      ["Save", on.save],
      ["Share", on.share],
      ["Cross-post to community", on.crossPost],
      ["Downvote with your Hive stake", on.downvote],
    ] as const) {
      if (!screen.queryByRole("menu")) await user.click(screen.getByRole("button", { name: "More actions" }));
      await user.click(within(await screen.findByRole("menu")).getByText(name));
      expect(handler).toHaveBeenCalledTimes(1);
    }
  });

  it("offers a snap's tip, share and downvote", async () => {
    renderBar("snap");
    const { menu } = await openMore();
    expect(itemNames(menu)).toEqual(["Tip", "Share", "Downvote with your Hive stake"]);
  });

  it("leaves Downvote out after payout, when the badge has no arrows", async () => {
    renderBar("comment", handlers(), { paidOut: true });
    const { menu } = await openMore();
    expect(itemNames(menu)).toEqual(["Tip"]);
  });

  it("offers Not interested in More only, with its state, and keeps More in the row at every width", async () => {
    const onToggle = vi.fn();
    renderBar("card", handlers(), { notInterested: { on: false, onToggle } });
    const more = screen.getByRole("button", { name: "More actions" });
    expect(more.parentElement?.className).not.toContain("hidden");
    const { user, menu } = await openMore();
    expect(itemNames(menu).at(-1)).toBe("Not interested");
    const item = within(menu).getByRole("menuitemcheckbox", { name: "Not interested" });
    expect(item.getAttribute("aria-checked")).toBe("false");
    await user.click(item);
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it("hides More from the widest rows when nothing lives only in it", () => {
    renderBar("card");
    expect(screen.getByRole("button", { name: "More actions" }).parentElement?.className).toContain("@min-[44rem]:hidden");
  });
});
