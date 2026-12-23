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
 * switch), with the broadcast, the viewer state and the vote context replaced: one-click votes
 * with the remembered weight, the weight control with its estimate, the first-downvote explanation,
 * roll back on refusal.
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

describe("voting", () => {
  it("one click upvotes with the remembered weight and shows the estimate at once", async () => {
    const user = userEvent.setup();
    await renderWithApp(<PostActions post={post} />, { session: testSession(), postingDeps: deps() });
    await user.click(up());
    await waitFor(() => expect(send).toHaveBeenCalledWith({ account: "alice", signing: "wallet" }, { author: "bob", permlink: "p1", weight: 5000 }));
    expect(up().getAttribute("aria-pressed")).toBe("true");
    expect(within(badge()).getByText("$2.00")).toBeTruthy(); // $1.00 + ≈ $1.00 for a 50 % vote
  });

  it("a second click on the pressed arrow removes the vote", async () => {
    const user = userEvent.setup();
    await renderWithApp(<PostActions post={post} />, { session: testSession(), postingDeps: deps() });
    await user.click(up());
    await waitFor(() => expect(up().getAttribute("aria-pressed")).toBe("true"));
    await waitFor(() => expect(up().hasAttribute("disabled")).toBe(false));
    await user.click(up());
    await waitFor(() => expect(send).toHaveBeenLastCalledWith(expect.anything(), { author: "bob", permlink: "p1", weight: 0 }), { timeout: 5_000 });
  }, 10_000);

  it("rolls back and explains when the chain refuses", async () => {
    send.mockResolvedValueOnce({ ok: false, error: "payout-lockout" });
    const user = userEvent.setup();
    await renderWithApp(<PostActions post={post} />, { session: testSession(), postingDeps: deps() });
    await user.click(up());
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(up().getAttribute("aria-pressed")).toBe("false");
    expect(within(badge()).getByText("$1.00")).toBeTruthy();
  });

  it("explains a downvote the first time, and only votes after confirmation", async () => {
    const user = userEvent.setup();
    await renderWithApp(<PostActions post={post} />, { session: testSession(), postingDeps: deps() });
    await user.click(down());
    const dialog = await screen.findByRole("dialog", { name: "Downvote with your Hive stake?" });
    expect(send).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "Downvote" }));
    await waitFor(() => expect(send).toHaveBeenCalledWith(expect.anything(), { author: "bob", permlink: "p1", weight: -10_000 }));
    expect(window.localStorage.getItem("vote:downvote-explained")).toBe("1");
  });

  it("the weight control: presets and slider with the estimate in HBD, remembered per direction", async () => {
    const user = userEvent.setup();
    await renderWithApp(<PostActions post={post} />, { session: testSession(), postingDeps: deps() });
    await user.click(within(badge()).getByRole("button", { name: /Choose your vote weight/ }));
    const panel = await screen.findByRole("dialog");
    expect(await within(panel).findByText("≈ $1.00 to the author")).toBeTruthy(); // 50 %, the remembered weight
    await user.click(within(panel).getByRole("button", { name: "25 %" }));
    expect(within(panel).getByText("≈ $0.50 to the author")).toBeTruthy();
    const slider = within(panel).getByRole("slider", { name: "Vote weight" });
    slider.focus();
    await user.keyboard("{ArrowRight}");
    expect(within(panel).getByText("26 %")).toBeTruthy();
    await user.click(within(panel).getByRole("button", { name: "Upvote 26 %" }));
    await waitFor(() => expect(send).toHaveBeenCalledWith(expect.anything(), { author: "bob", permlink: "p1", weight: 2600 }));
    expect(savePreferences).toHaveBeenCalledWith({ upPercent: 26, downPercent: 100 });
  });

  it("logged out: the arrows and the weight control open login", async () => {
    const user = userEvent.setup();
    await renderWithApp(<PostActions post={post} />, { postingDeps: deps() });
    await user.click(within(badge()).getByRole("button", { name: /Choose your vote weight/ }));
    expect(await screen.findByText("Log in to vote.")).toBeTruthy();
    expect(send).not.toHaveBeenCalled();
  });
});
