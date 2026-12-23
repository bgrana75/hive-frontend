// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PostActions } from "@/components/post/post-actions";
import type { VoteStoreDeps } from "@/components/vote/vote-store";
import type { VotePower } from "@/domain/vote/vote";
import { renderWithApp, testSession } from "@/test/app-providers";

/**
 * The live vote badge through the real wiring (posting provider → vote store → the posting
 * switch), with the broadcast, the viewer state and the vote context replaced. Every vote goes
 * through the weight control (owner, 2026-12-23): an arrow opens it at the remembered weight, only
 * its button votes; the pressed arrow offers Remove; the first downvote is explained first; roll
 * back on refusal.
 */

const toast = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ toast }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn() }) }));
vi.mock("@/domain/session/session.actions", () => ({}));
vi.mock("@/domain/signing/posting.actions", () => ({ signPosting: vi.fn(), recordPosting: vi.fn() }));
vi.mock("@/domain/vote/vote.actions", () => ({ loadVoteContext: vi.fn(), saveVotePreferences: vi.fn() }));
vi.mock("@/chain", async () => (await import("@/test/chain-mock")).chainMock);

// A large account: a full vote ≈ 2e12 rshares × 1e-12 HBD = $2.00.
const power: VotePower = { upMana: 1e14, upMax: 1e14, downMana: 2.5e13, downMax: 2.5e13, rcPercent: 90, reserveRate: 10, hbdPerRshare: 1e-12, asOf: "" };
const post = {
  author: { name: "bob", avatarUrl: "", profileUrl: "/@bob" },
  permlink: "p1",
  url: "/@bob/p1",
  title: "p1",
  likeCount: 0,
  replyCount: 0,
  payout: { amount: "$1.00", paidOut: false, milliHbd: 1000 },
};
const OK = { ok: true as const, value: { txId: "a".repeat(40), recorded: true } };

let send: ReturnType<typeof vi.fn<VoteStoreDeps["send"]>>;
let savePreferences: ReturnType<typeof vi.fn<VoteStoreDeps["savePreferences"]>>;
const deps = (preferences = { upPercent: 50, downPercent: 100 }) => ({
  vote: { send, savePreferences, loadContext: async () => ({ power, preferences }) },
  schedule: (run: () => void) => setTimeout(run, 0),
});

beforeEach(() => {
  window.localStorage.clear();
  send = vi.fn<VoteStoreDeps["send"]>(async () => OK);
  savePreferences = vi.fn<VoteStoreDeps["savePreferences"]>(async () => undefined);
});

const badge = () => screen.getByRole("group", { name: "Hive vote" });
const up = () => within(badge()).getByRole("button", { name: "Upvote with your Hive stake" });
const down = () => within(badge()).getByRole("button", { name: "Downvote with your Hive stake" });

const panel = () => screen.findByRole("dialog", { name: "Vote weight" });
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

describe("voting", () => {
  it("an arrow opens the control at the remembered weight and votes nothing", async () => {
    const user = userEvent.setup();
    await renderWithApp(<PostActions post={post} />, { session: testSession(), postingDeps: deps() });
    await user.click(up());
    const control = await panel();
    expect(await within(control).findByText("≈ $1.00 to the author")).toBeTruthy(); // 50 %, the remembered weight
    expect(within(control).getByRole("tab", { name: "Upvote" }).getAttribute("aria-selected")).toBe("true");
    expect(within(control).getByRole("button", { name: "Upvote 50 %" })).toBeTruthy();
    await settle();
    expect(send).not.toHaveBeenCalled();
    expect(up().getAttribute("aria-pressed")).toBe("false");
  });

  it("focuses the slider; Escape closes without voting and returns focus to the arrow", async () => {
    const user = userEvent.setup();
    await renderWithApp(<PostActions post={post} />, { session: testSession(), postingDeps: deps() });
    up().focus();
    await user.keyboard("{Enter}");
    const control = await panel();
    const slider = within(control).getByRole("slider", { name: "Vote weight" });
    await waitFor(() => expect(document.activeElement).toBe(slider));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(up()));
    expect(send).not.toHaveBeenCalled();
  });

  it("the button votes once with the chosen weight, shows the estimate at once and remembers the weight", async () => {
    const user = userEvent.setup();
    await renderWithApp(<PostActions post={post} />, { session: testSession(), postingDeps: deps() });
    await user.click(up());
    const control = await panel();
    await within(control).findByText("≈ $1.00 to the author");
    await user.click(within(control).getByRole("button", { name: "25 %" }));
    expect(within(control).getByText("≈ $0.50 to the author")).toBeTruthy();
    const slider = within(control).getByRole("slider", { name: "Vote weight" });
    slider.focus();
    await user.keyboard("{ArrowRight}");
    expect(within(control).getByText("26 %")).toBeTruthy();
    await user.click(within(control).getByRole("button", { name: "Upvote 26 %" }));
    await waitFor(() => expect(send).toHaveBeenCalledWith({ account: "alice", signing: "wallet" }, { author: "bob", permlink: "p1", weight: 2600 }));
    expect(send).toHaveBeenCalledTimes(1);
    expect(savePreferences).toHaveBeenCalledWith({ upPercent: 26, downPercent: 100 });
    await waitFor(() => expect(up().getAttribute("aria-pressed")).toBe("true"));
    expect(within(badge()).getByText("$1.52")).toBeTruthy(); // $1.00 + ≈ $0.52 for a 26 % vote
  });

  it("the pressed arrow opens the control with the current vote and Remove; removing is never one click", async () => {
    const user = userEvent.setup();
    await renderWithApp(<PostActions post={post} />, { session: testSession(), postingDeps: deps() });
    await user.click(up());
    await user.click(within(await panel()).getByRole("button", { name: "Upvote 50 %" }));
    await waitFor(() => expect(up().getAttribute("aria-pressed")).toBe("true"));
    await waitFor(() => expect(up().hasAttribute("disabled")).toBe(false));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await user.click(up());
    const control = await panel();
    expect(within(control).getByText("You upvoted at 50 %.")).toBeTruthy();
    expect(within(control).getByRole("button", { name: "Upvote 50 %" }).hasAttribute("disabled")).toBe(true);
    await settle();
    expect(send).toHaveBeenCalledTimes(1);
    await user.click(within(control).getByRole("button", { name: "Remove vote" }));
    await waitFor(() => expect(send).toHaveBeenLastCalledWith(expect.anything(), { author: "bob", permlink: "p1", weight: 0 }), { timeout: 5_000 });
    expect(send).toHaveBeenCalledTimes(2);
  }, 10_000);

  it("rolls back and explains when the chain refuses", async () => {
    send.mockResolvedValueOnce({ ok: false, error: "payout-lockout" });
    const user = userEvent.setup();
    await renderWithApp(<PostActions post={post} />, { session: testSession(), postingDeps: deps() });
    await user.click(up());
    await user.click(within(await panel()).getByRole("button", { name: "Upvote 50 %" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(up().getAttribute("aria-pressed")).toBe("false");
    expect(within(badge()).getByText("$1.00")).toBeTruthy();
  });

  it("the first downvote is explained first, then the control opens on Downvote; only its button votes", async () => {
    const user = userEvent.setup();
    await renderWithApp(<PostActions post={post} />, { session: testSession(), postingDeps: deps() });
    await user.click(down());
    const dialog = await screen.findByRole("dialog", { name: "Downvote with your Hive stake?" });
    await user.click(within(dialog).getByRole("button", { name: "Continue" }));
    expect(window.localStorage.getItem("vote:downvote-explained")).toBe("1");
    const control = await panel();
    expect(within(control).getByRole("tab", { name: "Downvote" }).getAttribute("aria-selected")).toBe("true");
    await settle();
    expect(send).not.toHaveBeenCalled();
    await user.click(within(control).getByRole("button", { name: "Downvote 100 %" }));
    await waitFor(() => expect(send).toHaveBeenCalledWith(expect.anything(), { author: "bob", permlink: "p1", weight: -10_000 }));
  });

  it("a downvote chosen on the tab without the explanation is explained, then sent", async () => {
    const user = userEvent.setup();
    await renderWithApp(<PostActions post={post} />, { session: testSession(), postingDeps: deps() });
    await user.click(up());
    const control = await panel();
    await user.click(within(control).getByRole("tab", { name: "Downvote" }));
    await user.click(within(control).getByRole("button", { name: "Downvote 100 %" }));
    const dialog = await screen.findByRole("dialog", { name: "Downvote with your Hive stake?" });
    expect(send).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "Downvote" }));
    await waitFor(() => expect(send).toHaveBeenCalledWith(expect.anything(), { author: "bob", permlink: "p1", weight: -10_000 }));
  });

  it("logged out: the arrows open login", async () => {
    const user = userEvent.setup();
    await renderWithApp(<PostActions post={post} />, { postingDeps: deps() });
    await user.click(up());
    expect(await screen.findByText("Log in to vote.")).toBeTruthy();
    expect(send).not.toHaveBeenCalled();
  });
});
