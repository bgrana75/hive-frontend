// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { sampleWallet } from "@/app/[locale]/dev/ui/wallet-sample";
import { Button } from "@/components/ui/button";
import type { Session } from "@/domain/session/session";
import type { WalletBalances } from "@/domain/wallet/wallet";
import { renderWithApp, testServerSession, testSession } from "@/test/app-providers";
import { chainMock } from "@/test/chain-mock";

import { useWalletActions } from "./wallet-actions-provider";
import type { WalletActionRequest } from "./wallet-forms";

/**
 * The money-action dialog end to end over the fake wallet: validation, the review of exactly what
 * will be signed, the active-key broadcast, the result; a Google-only session must connect a
 * wallet first, and a wallet for another account is refused. Nothing reaches a real chain.
 */

const m = vi.hoisted(() => ({
  refreshWallet: vi.fn(),
  loadMyWallet: vi.fn(),
  checkAccountExists: vi.fn(),
  router: { refresh: vi.fn(), replace: vi.fn(), push: vi.fn() },
}));
vi.mock("next/cache", () => ({ cacheLife: () => undefined, cacheTag: () => undefined }));
vi.mock("next/navigation", () => ({ useRouter: () => m.router }));
vi.mock("@/domain/wallet/wallet.actions", () => ({
  refreshWallet: m.refreshWallet,
  loadMyWallet: m.loadMyWallet,
  checkAccountExists: m.checkAccountExists,
  loadMoreWalletHistory: vi.fn(),
}));
vi.mock("@/domain/session/session.actions", () => ({ refreshViewer: vi.fn(), logout: vi.fn(), logoutEverywhere: vi.fn() }));
vi.mock("@/domain/signing/posting.actions", () => ({ signPosting: vi.fn(), recordPosting: vi.fn(async () => ({ success: true })) }));
vi.mock("@/domain/vote/vote.actions", () => ({ loadVoteContext: vi.fn(), saveVotePreferences: vi.fn() }));
vi.mock("@/chain", async () => (await import("@/test/chain-mock")).chainMock);
vi.mock("@/components/ui/toast", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

const TX = "a".repeat(40);
let wallet: WalletBalances;

beforeEach(() => {
  vi.clearAllMocks();
  wallet = sampleWallet("alice");
  m.checkAccountExists.mockResolvedValue({ success: true, data: { exists: true } });
  m.loadMyWallet.mockResolvedValue({ success: true, data: wallet });
  m.refreshWallet.mockResolvedValue({ success: true });
  chainMock.isWalletConnected.mockResolvedValue(true);
  chainMock.broadcastWithActiveKey.mockResolvedValue({ ok: true, value: { txId: TX } });
});

function Opener({ request, seed }: { request: WalletActionRequest; seed?: WalletBalances | null }) {
  const { open } = useWalletActions();
  return <Button onClick={() => open(request, seed)}>open</Button>;
}

async function openDialog(request: WalletActionRequest, session: Session = testSession("alice"), seed: WalletBalances | null = wallet) {
  const user = userEvent.setup();
  await renderWithApp(<Opener request={request} seed={seed} />, { session });
  await user.click(screen.getByRole("button", { name: "open" }));
  return { user, dialog: await screen.findByRole("dialog") };
}

describe("transfer", () => {
  it("validates, reviews exactly what will be signed, then broadcasts with the active key", async () => {
    const { user, dialog } = await openDialog({ kind: "transfer" });
    await user.click(await within(dialog).findByRole("tab", { name: "HBD" }));
    await user.type(within(dialog).getByLabelText("Recipient"), "Bob");
    await user.type(within(dialog).getByLabelText("Amount (HBD)"), "1.5");
    await user.type(within(dialog).getByLabelText("Memo (optional)"), "thanks");
    await user.click(within(dialog).getByRole("button", { name: "Review" }));

    expect(m.checkAccountExists).toHaveBeenCalledWith("bob");
    const review = await within(dialog).findByText("Check every detail. Your wallet will ask you to approve exactly this.");
    expect(review).toBeTruthy();
    expect(within(dialog).getByText("@alice")).toBeTruthy();
    expect(within(dialog).getByText("@bob")).toBeTruthy();
    expect(within(dialog).getByText("1.500 HBD")).toBeTruthy();
    expect(within(dialog).getByText("A transfer cannot be undone. Check the account name.")).toBeTruthy();
    expect(within(dialog).getByText("The memo is public.")).toBeTruthy();
    expect(chainMock.broadcastWithActiveKey).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole("button", { name: "Approve in wallet" }));
    expect(chainMock.broadcastWithActiveKey).toHaveBeenCalledWith("alice", [["transfer", { from: "alice", to: "bob", amount: "1.500 HBD", memo: "thanks" }]]);
    expect(await within(dialog).findByText(TX)).toBeTruthy();
  });

  it("refuses more than the balance, too many decimals, an unknown recipient and yourself", async () => {
    const { user, dialog } = await openDialog({ kind: "transfer", symbol: "HIVE" });
    const amount = within(dialog).getByLabelText("Amount (HIVE)");
    await user.type(within(dialog).getByLabelText("Recipient"), "alice");
    await user.type(amount, "99999");
    await user.click(within(dialog).getByRole("button", { name: "Review" }));
    expect(await within(dialog).findByText("This is your own account.")).toBeTruthy();
    expect(within(dialog).getByText("More than available (1,250.481 HIVE).")).toBeTruthy();

    await user.clear(amount);
    await user.type(amount, "1.0001");
    await user.click(within(dialog).getByRole("button", { name: "Review" }));
    expect(await within(dialog).findByText("Use at most 3 decimals.")).toBeTruthy();

    m.checkAccountExists.mockResolvedValue({ success: true, data: { exists: false } });
    await user.clear(within(dialog).getByLabelText("Recipient"));
    await user.type(within(dialog).getByLabelText("Recipient"), "nobody");
    await user.clear(amount);
    await user.type(amount, "1");
    await user.click(within(dialog).getByRole("button", { name: "Review" }));
    expect(await within(dialog).findByText("There is no Hive account with this name.")).toBeTruthy();
    expect(chainMock.broadcastWithActiveKey).not.toHaveBeenCalled();
  });

  it("warns about an exchange without a memo, on the form and in the review", async () => {
    const { user, dialog } = await openDialog({ kind: "transfer" });
    await user.type(within(dialog).getByLabelText("Recipient"), "binance-hot");
    expect(within(dialog).getByText(/is an exchange/)).toBeTruthy();
    await user.type(within(dialog).getByLabelText("Amount (HIVE)"), "10");
    await user.click(within(dialog).getByRole("button", { name: "Review" }));
    expect(await within(dialog).findByText("No memo for an exchange: the deposit may be lost.")).toBeTruthy();
  });

  it("explains a chain refusal in plain words and lets the user retry", async () => {
    chainMock.broadcastWithActiveKey.mockResolvedValueOnce({ ok: false, error: "insufficient-funds" });
    const { user, dialog } = await openDialog({ kind: "transfer" });
    await user.type(within(dialog).getByLabelText("Recipient"), "bob");
    await user.type(within(dialog).getByLabelText("Amount (HIVE)"), "1");
    await user.click(within(dialog).getByRole("button", { name: "Review" }));
    await user.click(await within(dialog).findByRole("button", { name: "Approve in wallet" }));
    expect(await within(dialog).findByText("Your balance is too small for this. Nothing was sent.")).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Try again" }));
    expect(await within(dialog).findByText(TX)).toBeTruthy();
  });
});

describe("after the wallet answers", () => {
  /** A transfer through to the wallet's answer, on fake timers (advanced by hand). */
  async function sendTransfer() {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await renderWithApp(<Opener request={{ kind: "transfer" }} seed={wallet} />, { session: testSession("alice") });
    await user.click(screen.getByRole("button", { name: "open" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Recipient"), "bob");
    await user.type(within(dialog).getByLabelText("Amount (HIVE)"), "1");
    await user.click(within(dialog).getByRole("button", { name: "Review" }));
    await user.click(await within(dialog).findByRole("button", { name: "Approve in wallet" }));
    return dialog;
  }

  it("reads the balances again after a success, at 3.5 s and at 10 s, and only then", async () => {
    try {
      const dialog = await sendTransfer();
      expect(await within(dialog).findByText(TX)).toBeTruthy();
      expect(m.refreshWallet).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(3_500);
      expect(m.refreshWallet).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(6_500);
      expect(m.refreshWallet).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(m.refreshWallet).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("changes nothing when the wallet prompt is cancelled: no refresh, no new read, the user can try again", async () => {
    chainMock.broadcastWithActiveKey.mockResolvedValueOnce({ ok: false, error: "cancelled" });
    try {
      const dialog = await sendTransfer();
      expect(await within(dialog).findByRole("button", { name: "Try again" })).toBeTruthy();
      await vi.advanceTimersByTimeAsync(20_000);
      expect(m.refreshWallet).not.toHaveBeenCalled();
      // The balances came with the dialog (seeded) and are never re-read or adjusted by a failed send.
      expect(m.loadMyWallet).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("wallet connection", () => {
  it("tells a Google-only session that money needs its own wallet, and refuses a wallet for another account", async () => {
    chainMock.isWalletConnected.mockResolvedValue(false);
    chainMock.connectWallet.mockResolvedValue({ ok: false, error: "wrong-account" });
    const { user, dialog } = await openDialog({ kind: "transfer" }, testServerSession("alice"));
    expect(await within(dialog).findByText("This needs your Hive wallet")).toBeTruthy();
    // Wallet rows get their buttons a task after mount (availability check): wait for them.
    const keychain = (await within(dialog).findAllByRole("button", { name: /connect/i }))[0];
    await user.click(keychain);
    expect(chainMock.connectWallet).toHaveBeenCalledWith("keychain", "alice");
    expect(await within(dialog).findByText(/Only @alice can do this here/)).toBeTruthy();
    expect(chainMock.broadcastWithActiveKey).not.toHaveBeenCalled();
  });

  it("continues to the form once the right wallet is connected", async () => {
    chainMock.isWalletConnected.mockResolvedValue(false);
    chainMock.connectWallet.mockResolvedValue({ ok: true, value: undefined });
    const { user, dialog } = await openDialog({ kind: "power-up" }, testServerSession("alice"));
    await user.click((await within(await within(dialog).findByRole("list")).findAllByRole("button", { name: /connect/i }))[0]);
    expect(await within(dialog).findByLabelText("Power up for")).toBeTruthy();
  });
});

describe("other actions", () => {
  it("removes a delegation straight from its review, with 0 VESTS", async () => {
    const { user, dialog } = await openDialog({ kind: "delegate-remove", to: "hivebuzz" });
    expect(await within(dialog).findByText(/returns to you after 5 days/)).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Approve in wallet" }));
    expect(chainMock.broadcastWithActiveKey).toHaveBeenCalledWith("alice", [
      ["delegate_vesting_shares", { delegator: "alice", delegatee: "hivebuzz", vesting_shares: "0.000000 VESTS" }],
    ]);
  });

  it("previews the power-down schedule and signs the VESTS for the HP typed", async () => {
    const { user, dialog } = await openDialog({ kind: "power-down" });
    expect(within(dialog).getByText(/A power down of .* a week is running/)).toBeTruthy();
    await user.type(within(dialog).getByLabelText("Amount (HP)"), "13");
    expect(within(dialog).getByText("Schedule (13 payments)")).toBeTruthy();
    expect(within(dialog).getByText("Can be powered down: 4,944.416 HP")).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Review" }));
    await user.click(await within(dialog).findByRole("button", { name: "Approve in wallet" }));
    const [[, [operation]]] = chainMock.broadcastWithActiveKey.mock.calls;
    expect(operation[0]).toBe("withdraw_vesting");
    expect(operation[1].account).toBe("alice");
    expect(operation[1].vesting_shares).toMatch(/^\d+\.\d{6} VESTS$/);
  });

  it("reads the balances when opened without them (a tip from a post)", async () => {
    const { dialog } = await openDialog({ kind: "transfer", to: "bob", presets: ["0.100", "1.000"] }, testSession("alice"), null);
    await waitFor(() => expect(m.loadMyWallet).toHaveBeenCalled());
    expect(await within(dialog).findByRole("button", { name: "1.000 HIVE" })).toBeTruthy();
    expect((within(dialog).getByLabelText("Recipient") as HTMLInputElement).value).toBe("bob");
  });
});

describe("claim rewards", () => {
  it("claims exactly the unclaimed amounts through the posting route, for the owner only", async () => {
    const { WalletOverview } = await import("./wallet-overview");
    const user = userEvent.setup();
    chainMock.broadcast.mockResolvedValue({ ok: true, value: { txId: TX } });
    await renderWithApp(<WalletOverview wallet={wallet} />, { session: testSession("alice") });
    await user.click(screen.getByRole("button", { name: "Claim rewards" }));
    await waitFor(() =>
      expect(chainMock.broadcast).toHaveBeenCalledWith("alice", [
        ["claim_reward_balance", { account: "alice", reward_hive: "0.000 HIVE", reward_hbd: "1.204 HBD", reward_vests: "5811.402215 VESTS" }],
      ]),
    );
    expect(chainMock.broadcastWithActiveKey).not.toHaveBeenCalled();
  });

  it("shows no money buttons to a visitor", async () => {
    const { WalletOverview } = await import("./wallet-overview");
    await renderWithApp(<WalletOverview wallet={wallet} />, { session: testSession("bob") });
    expect(screen.queryByRole("button", { name: "Claim rewards" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Send" })).toBeNull();
    expect(screen.getByText("1,250.481")).toBeTruthy();
  });
});
