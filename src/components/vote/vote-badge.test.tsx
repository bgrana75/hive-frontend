// @vitest-environment jsdom
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { renderWithIntl } from "@/test/render";

import { VoteBadge } from "./vote-badge";

describe("VoteBadge", () => {
  it("before payout: a labelled group with both arrows and the amount", async () => {
    const onUpvote = vi.fn();
    const onDownvote = vi.fn();
    renderWithIntl(<VoteBadge amount="$14.99" onUpvote={onUpvote} onDownvote={onDownvote} />);
    const group = screen.getByRole("group", { name: "Hive vote" });
    expect(within(group).getByText("$14.99")).toBeTruthy();
    await userEvent.click(within(group).getByRole("button", { name: "Upvote with your Hive stake" }));
    await userEvent.click(within(group).getByRole("button", { name: "Downvote with your Hive stake" }));
    expect(onUpvote).toHaveBeenCalledTimes(1);
    expect(onDownvote).toHaveBeenCalledTimes(1);
  });

  it("marks the current user's vote as pressed", () => {
    renderWithIntl(<VoteBadge amount="$1.00" vote="up" />);
    expect(screen.getByRole("button", { name: "Upvote with your Hive stake" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "Downvote with your Hive stake" }).getAttribute("aria-pressed")).toBe("false");
  });

  it("a voted arrow is a filled circle in the vote's colour, so it reads as voted in both themes (regression)", () => {
    renderWithIntl(<VoteBadge amount="$2.01" vote="up" />);
    const group = screen.getByRole("group", { name: "Hive vote" });
    expect(group.className).toContain("[&_[data-direction=up][aria-pressed=true]]:bg-payout");
    expect(group.className).toContain("[&_[data-direction=up][aria-pressed=true]]:text-payout-foreground");
    expect(group.className).toContain("[&_[data-direction=down][aria-pressed=true]]:bg-destructive");
  });

  it("after payout: only the final amount, no arrows", () => {
    renderWithIntl(<VoteBadge amount="$13.24" paidOut />);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(screen.queryByRole("group")).toBeNull();
    expect(screen.getByText("$13.24")).toBeTruthy();
    expect(screen.getByText("Final payout")).toBeTruthy();
  });
});

describe("VoteBadge with the weight control", () => {
  it("the arrows open the control (never a vote); the amount is plain text; an estimate says so", async () => {
    const onUpvote = vi.fn();
    const onDownvote = vi.fn();
    renderWithIntl(
      <VoteBadge amount="$1.20" estimated vote="up" votePercent={50} onUpvote={onUpvote} onDownvote={onDownvote} weightPanel={<p>panel</p>} />,
    );
    const up = screen.getByRole("button", { name: "Upvote with your Hive stake" });
    expect(up.getAttribute("aria-haspopup")).toBe("dialog");
    expect(up.getAttribute("aria-expanded")).toBe("false");
    expect(up.getAttribute("aria-description")).toBe("You upvoted at 50 %");
    await userEvent.click(up);
    await userEvent.click(screen.getByRole("button", { name: "Downvote with your Hive stake" }));
    expect(onUpvote).toHaveBeenCalledTimes(1);
    expect(onDownvote).toHaveBeenCalledTimes(1);
    expect(screen.getAllByRole("button")).toHaveLength(2);
    expect(screen.getByText("Pending payout, including the estimated value of your vote")).toBeTruthy();
  });

  it("shows the control, titled, when open; Escape asks to close it", async () => {
    const onOpenChange = vi.fn();
    renderWithIntl(<VoteBadge amount="$1.20" weightPanel={<p>the panel</p>} weightOpen onWeightOpenChange={onOpenChange} />);
    const dialog = await screen.findByRole("dialog", { name: "Vote weight" });
    expect(within(dialog).getByText("the panel")).toBeTruthy();
    await userEvent.keyboard("{Escape}");
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
