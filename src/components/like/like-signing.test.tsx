// @vitest-environment jsdom
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PostActions } from "@/components/post/post-actions";
import type { LikeStoreDeps } from "@/components/like/like-store";
import { chainMock } from "@/test/chain-mock";
import { renderWithApp, testServerSession, testSession } from "@/test/app-providers";

/**
 * The same tap in both signing modes, through the real wiring (like provider → sendLikes → submitPostingAction →
 * the one switch in src/chain): the wallet signs for a wallet session; our server signs for a session it
 * signs for, without a wallet prompt, and records the pending like itself. The user sees the same
 * heart either way. Only the wallet and the Server Actions are replaced.
 */

const toast = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }));
const actions = vi.hoisted(() => ({ recordPosting: vi.fn(), signPosting: vi.fn() }));
const router = vi.hoisted(() => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ toast }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/domain/session/session.actions", () => ({}));
vi.mock("@/domain/signing/posting.actions", () => actions);
vi.mock("@/domain/vote/vote.actions", () => ({ loadVoteContext: vi.fn(), saveVotePreferences: vi.fn() }));
vi.mock("@/chain", async () => (await import("@/test/chain-mock")).chainMock);

const TX = "b".repeat(40);
const post = {
  author: { name: "bob", avatarUrl: "", profileUrl: "/@bob" },
  permlink: "p1",
  url: "/@bob/p1",
  title: "p1",
  likeCount: 5,
  replyCount: 0,
  payout: { amount: "$1.00", paidOut: false, milliHbd: 1000 },
};
const intents = [{ author: "bob", permlink: "p1", action: "like" }];
type Fn<K extends keyof LikeStoreDeps> = NonNullable<LikeStoreDeps[K]>;
// Only the viewer-state request and the batching timer are replaced; broadcast and record are real.
const likeDeps = () => ({
  fetchStates: vi.fn<Fn<"fetchStates">>(async () => ({})),
  schedule: vi.fn<Fn<"schedule">>((run) => setTimeout(run, 0)),
});

beforeEach(() => {
  vi.clearAllMocks();
  chainMock.isWalletConnected.mockResolvedValue(false);
  chainMock.broadcast.mockResolvedValue({ ok: true, value: { txId: TX } });
  actions.recordPosting.mockResolvedValue({ success: true, data: undefined });
  actions.signPosting.mockResolvedValue({ success: true, data: { txId: TX } });
});

const heart = (name: string) => screen.getByRole("button", { name });

async function tap(session: ReturnType<typeof testSession>) {
  const user = userEvent.setup();
  await renderWithApp(<PostActions post={post} />, { session, likeDeps: likeDeps() });
  await user.click(heart("Like 5"));
}

describe("one like, both signing modes", () => {
  it("wallet session: the wallet signs the custom_json, then the pending like is recorded", async () => {
    await tap(testSession("alice"));
    await waitFor(() => expect(actions.recordPosting).toHaveBeenCalledWith("like", { intents }, TX));
    expect(chainMock.broadcast).toHaveBeenCalledWith("alice", [
      ["custom_json", expect.objectContaining({ id: "like", required_posting_auths: ["alice"], required_auths: [] })],
    ]);
    expect(actions.signPosting).not.toHaveBeenCalled();
    expect(heart("Like 6").getAttribute("aria-pressed")).toBe("true");
  });

  it("server session: our server signs (no wallet prompt) and records the pending like itself", async () => {
    await tap(testServerSession("alice"));
    await waitFor(() => expect(actions.signPosting).toHaveBeenCalledWith("like", { intents }));
    expect(chainMock.broadcast).not.toHaveBeenCalled();
    expect(actions.recordPosting).not.toHaveBeenCalled();
    expect(heart("Like 6").getAttribute("aria-pressed")).toBe("true");
  });

  it("server refusal without a connected wallet: the heart rolls back and the error points to Settings", async () => {
    actions.signPosting.mockResolvedValue({ success: false, error: "authority-missing" });
    await tap(testServerSession("alice"));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(heart("Like 5").getAttribute("aria-pressed")).toBe("false");
    const [message, options] = toast.error.mock.calls[0];
    expect(message).toContain("can no longer sign for your account");
    options.action.onClick();
    expect(router.push).toHaveBeenCalledWith("/settings");
    expect(chainMock.broadcast).not.toHaveBeenCalled();
  });

  it("server refusal with the wallet connected: the wallet signs instead", async () => {
    actions.signPosting.mockResolvedValue({ success: false, error: "server-signing-off" });
    chainMock.isWalletConnected.mockResolvedValue(true);
    await tap(testServerSession("alice"));
    await waitFor(() => expect(actions.recordPosting).toHaveBeenCalledWith("like", { intents }, TX));
    expect(chainMock.broadcast).toHaveBeenCalledTimes(1);
    expect(heart("Like 6").getAttribute("aria-pressed")).toBe("true");
  });

  it("other server refusals are shown, not retried in the wallet", async () => {
    actions.signPosting.mockResolvedValue({ success: false, error: "rc-exhausted" });
    chainMock.isWalletConnected.mockResolvedValue(true);
    await tap(testServerSession("alice"));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(toast.error.mock.calls[0][0]).toContain("Resource Credits");
    expect(chainMock.broadcast).not.toHaveBeenCalled();
    expect(heart("Like 5").getAttribute("aria-pressed")).toBe("false");
  });
});
