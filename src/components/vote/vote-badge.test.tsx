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

  it("after payout: only the final amount, no arrows", () => {
    renderWithIntl(<VoteBadge amount="$13.24" paidOut />);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(screen.queryByRole("group")).toBeNull();
    expect(screen.getByText("$13.24")).toBeTruthy();
    expect(screen.getByText("Final payout")).toBeTruthy();
  });
});

describe("VoteBadge with the weight control", () => {
  it("the amount opens the weight panel; an estimated amount says so", async () => {
    const onOpenChange = vi.fn();
    renderWithIntl(
      <VoteBadge amount="$1.20" estimated vote="up" votePercent={50} weightPanel={<p>panel</p>} weightOpen={false} onWeightOpenChange={onOpenChange} />,
    );
    const trigger = screen.getByRole("button", { name: "Pending payout $1.20. Choose your vote weight" });
    await userEvent.click(trigger);
    expect(onOpenChange).toHaveBeenCalledWith(true);
    expect(screen.getByText("Pending payout, including the estimated value of your vote")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Upvote with your Hive stake" }).getAttribute("aria-description")).toBe("You upvoted at 50 %");
  });

  it("shows the panel when open", () => {
    renderWithIntl(<VoteBadge amount="$1.20" weightPanel={<p>the panel</p>} weightOpen />);
    expect(screen.getByText("the panel")).toBeTruthy();
  });
});
