// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { PostActions } from "@/components/post/post-actions";
import type { Session } from "@/domain/session/session";
import { toUserRef } from "@/domain/user/user";
import type { Voter } from "@/domain/vote/vote";
import type { VotersResult } from "@/domain/vote/vote.actions";
import { renderWithApp, testSession } from "@/test/app-providers";

/**
 * Who voted: the payout amount is a button (not an arrow) that opens the list. Nothing is loaded
 * with the page; the list loads when opened, biggest vote first, the viewer's own vote pinned,
 * downvotes marked, "Show more" pages and a sort switch that starts over.
 */

const m = vi.hoisted(() => ({ loadVoters: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn() }) }));
vi.mock("@/domain/session/session.actions", () => ({}));
vi.mock("@/domain/signing/posting.actions", () => ({ signPosting: vi.fn(), recordPosting: vi.fn() }));
vi.mock("@/domain/vote/vote.actions", () => ({ loadVoteContext: vi.fn(), saveVotePreferences: vi.fn(), loadVoters: m.loadVoters }));
vi.mock("@/domain/content/content.actions", () => ({ previewBody: vi.fn() }));
vi.mock("@/chain", async () => (await import("@/test/chain-mock")).chainMock);

const voter = (name: string, weight: number, rshares: number, votedAt = "2026-12-23T09:00:00.000Z"): Voter => ({ voter: toUserRef(name), weight, rshares, votedAt });
const post = { author: toUserRef("bob"), permlink: "p", url: "/@bob/p", title: "P", likeCount: 0, replyCount: 0, payout: { amount: "$2.00", paidOut: false, milliHbd: 2000 } };
const result = (data: Partial<VotersResult>) => ({ success: true, data: { voters: [], next: null, summary: null, mine: null, asOf: "2026-12-23T10:00:00.000Z", ...data } });

async function open(session: Session | null = testSession("mengao"), liveCount: number | null = null) {
  const user = userEvent.setup();
  await renderWithApp(<PostActions post={post} />, {
    session,
    postingDeps: {
      fetchState: async () => ({ votes: {}, follows: {}, communities: {} }),
      fetchVoteCounts: async () => (liveCount === null ? null : { "bob/p": liveCount }),
      schedule: (run) => setTimeout(run, 0),
    },
  });
  const label = liveCount === null ? "Pending payout $2.00. Show who voted" : `Pending payout $2.00, ${liveCount} votes. Show who voted`;
  const trigger = await screen.findByRole("button", { name: label });
  return { user, trigger };
}

describe("the voters list", () => {
  it("loads nothing until opened; then biggest first, each vote's share, a downvote marked, the count in the title", async () => {
    m.loadVoters.mockReset().mockResolvedValueOnce(
      result({ voters: [voter("whale", 10000, 3e12), voter("grumpy", -5000, -1e12), voter("minnow", 2500, 5e8), voter("dust", 100, 1e5)], summary: { total: 4, netRshares: 2e12 } }),
    );
    const { user, trigger } = await open(undefined, 4);
    expect(trigger.textContent).toBe("4$2.00"); // the live count next to the arrow, before anything is opened
    expect(trigger.getAttribute("aria-haspopup")).toBe("dialog");
    expect(trigger.querySelector("svg")).toBeNull(); // text, not a third arrow
    expect(m.loadVoters).not.toHaveBeenCalled();

    await user.click(trigger);
    const dialog = await screen.findByRole("dialog", { name: "4 votes · $2.00 pending" });
    expect(m.loadVoters).toHaveBeenCalledWith({ author: "bob", permlink: "p", sort: "value", cursor: null });
    const rows = within(dialog).getAllByRole("listitem");
    expect(rows.map((row) => row.getAttribute("data-account"))).toEqual(["whale", "grumpy", "minnow", "dust"]);
    expect(within(rows[0]).getByText("$3.00")).toBeTruthy();
    expect(within(rows[0]).getByText("100 %")).toBeTruthy();
    expect(within(rows[1]).getByText("Downvote")).toBeTruthy();
    expect(within(rows[1]).getByText("−50 %")).toBeTruthy();
    expect(within(rows[1]).getByText("−$1.00")).toBeTruthy();
    expect(within(rows[2]).getByText("$0.001")).toBeTruthy();
    expect(within(rows[3]).getByText("< $0.001")).toBeTruthy(); // never "$0.00"
    expect(within(rows[0]).getByRole("link", { name: /whale/ }).getAttribute("href")).toBe("/@whale");
  });

  it("pins the viewer's own vote first, marked, even when it is not on the first page", async () => {
    m.loadVoters.mockReset().mockResolvedValueOnce(result({ voters: [voter("whale", 10000, 3e12)], mine: voter("mengao", 8000, 1e9), summary: { total: 900, netRshares: 3e12 } }));
    const { user, trigger } = await open();
    await user.click(trigger);
    const dialog = await screen.findByRole("dialog", { name: "900 votes · $2.00 pending" });
    const rows = within(dialog).getAllByRole("listitem");
    expect(rows[0].getAttribute("data-account")).toBe("mengao");
    expect(within(rows[0]).getByText("You ·")).toBeTruthy();
  });

  it("'Show more' loads the next page after the cursor; switching to Newest starts over", async () => {
    m.loadVoters
      .mockReset()
      .mockResolvedValueOnce(result({ voters: [voter("a-one", 10000, 3e12)], next: "3000000000000~a-one", summary: { total: 2, netRshares: 4e12 } }))
      .mockResolvedValueOnce(result({ voters: [voter("b-two", 10000, 1e12)], next: null }))
      .mockResolvedValueOnce(result({ voters: [voter("b-two", 10000, 1e12, "2026-12-23T09:59:00.000Z")], next: null, summary: { total: 2, netRshares: 4e12 } }));
    const { user, trigger } = await open();
    await user.click(trigger);
    const dialog = await screen.findByRole("dialog", { name: "2 votes · $2.00 pending" });
    await user.click(within(dialog).getByRole("button", { name: "Show more" }));
    await waitFor(() => expect(within(dialog).getAllByRole("listitem")).toHaveLength(2));
    expect(m.loadVoters).toHaveBeenLastCalledWith({ author: "bob", permlink: "p", sort: "value", cursor: "3000000000000~a-one" });
    expect(within(dialog).queryByRole("button", { name: "Show more" })).toBeNull();

    await user.click(within(dialog).getByRole("tab", { name: "Newest" }));
    await waitFor(() => expect(within(dialog).getAllByRole("listitem")).toHaveLength(1));
    expect(m.loadVoters).toHaveBeenLastCalledWith({ author: "bob", permlink: "p", sort: "newest", cursor: null });
  });

  it("logged out: shows an error with a retry, then the empty state", async () => {
    m.loadVoters.mockReset().mockResolvedValueOnce({ success: false, error: "unavailable" }).mockResolvedValueOnce(result({ summary: { total: 0, netRshares: 0 } }));
    const { user, trigger } = await open(null);
    await user.click(trigger);
    const dialog = await screen.findByRole("dialog");
    const retry = await within(dialog).findByRole("button", { name: "Try again" });
    expect(m.loadVoters).toHaveBeenCalledTimes(1); // a failure is not retried on its own
    await user.click(retry);
    expect(await within(dialog).findByText("No votes yet.")).toBeTruthy();
  });
});
