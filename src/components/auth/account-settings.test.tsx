// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AuthorityState } from "@/domain/app-authority/app-authority";
import type { LinkSettings } from "@/domain/account-link/account-link";
import type { Session } from "@/domain/session/session";
import { chainMock } from "@/test/chain-mock";
import { renderWithApp, testServerSession, testSession } from "@/test/app-providers";

import { AccountSettings } from "./account-settings";

/**
 * The settings page's authority section in every state: "Remove authority" is offered whenever the
 * app account is (or may be) in the posting authority, for Google and wallet sessions, whether or
 * not server signing is on, and after unlinking; Grant only to Google-linked sessions. Removing
 * goes through the revoke path and the wallet's active key, and the panel shows the new state at once.
 */

const m = vi.hoisted(() => ({
  prepareAuthorityChange: vi.fn(),
  confirmAuthorityChange: vi.fn(),
  unlink: vi.fn(),
  refreshViewer: vi.fn(),
  router: { refresh: vi.fn(), replace: vi.fn(), push: vi.fn() },
}));
vi.mock("next/navigation", () => ({ useRouter: () => m.router }));
vi.mock("@/domain/app-authority/app-authority.actions", () => ({
  prepareAuthorityChange: m.prepareAuthorityChange,
  confirmAuthorityChange: m.confirmAuthorityChange,
}));
vi.mock("@/domain/account-link/account-link.actions", () => ({ unlink: m.unlink, startLink: vi.fn(), completeLink: vi.fn() }));
vi.mock("@/domain/session/session.actions", () => ({ refreshViewer: m.refreshViewer, logout: vi.fn(), logoutEverywhere: vi.fn() }));
vi.mock("@/domain/signing/posting.actions", () => ({ signPosting: vi.fn(), recordPosting: vi.fn() }));
vi.mock("@/domain/vote/vote.actions", () => ({ loadVoteContext: vi.fn(), saveVotePreferences: vi.fn() }));
vi.mock("@/chain", async () => (await import("@/test/chain-mock")).chainMock);
vi.mock("@/components/ui/toast", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

const REVOKE_OPERATION = ["account_update2", { account: "alice" }];

beforeEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
  m.prepareAuthorityChange.mockResolvedValue({ success: true, data: { kind: "update", operation: REVOKE_OPERATION } });
  m.confirmAuthorityChange.mockResolvedValue({ success: true, data: { status: "missing" } });
  m.refreshViewer.mockResolvedValue({ success: false, error: "forbidden-origin" });
  chainMock.isWalletConnected.mockResolvedValue(true);
  chainMock.broadcastWithActiveKey.mockResolvedValue({ ok: true, value: { txId: "d".repeat(40) } });
});

const googleSettings = (authority: AuthorityState | null, account: string | null = "alice", recentSignIn = false): LinkSettings => ({
  email: "alice@example.com",
  account,
  recentSignIn,
  authority,
});
const walletSettings = (authority: AuthorityState): LinkSettings => ({ email: null, account: "alice", recentSignIn: false, authority });
const googleSession = (signingState: Session["signingState"]): Session => ({
  ...testServerSession("alice"),
  signing: signingState === "server" ? "server" : "wallet",
  signingState,
});

async function renderSettings(settings: LinkSettings, session: Session | null) {
  const google = settings.email ? { email: settings.email, account: settings.account, authority: settings.authority } : null;
  await renderWithApp(<AccountSettings settings={settings} />, { session, google });
}

const removeButtons = () => screen.queryAllByRole("button", { name: "Remove authority" });
const panel = () => document.querySelector('[data-slot="app-authority"]') as HTMLElement | null;

describe("Settings: the app account's authority", () => {
  it("not linked: no authority section, the Google steps instead", async () => {
    await renderSettings(googleSettings(null, null), null);
    expect(panel()).toBeNull();
    expect(removeButtons()).toHaveLength(0);
    expect(document.querySelector('[data-slot="google-steps"]')).not.toBeNull();
  });

  it("linked, not granted: Grant (behind a fresh Google sign-in), no Remove", async () => {
    await renderSettings(googleSettings("missing"), googleSession("no-authority"));
    expect(within(panel()!).getByText("Not granted")).toBeTruthy();
    expect(removeButtons()).toHaveLength(0);
    expect(within(panel()!).getByText("Confirm with Google")).toBeTruthy();
  });

  it("linked, granted, server signing OFF (no key, switch off): Granted and Remove authority", async () => {
    await renderSettings(googleSettings("granted"), googleSession("switched-off"));
    expect(within(panel()!).getByText("Granted")).toBeTruthy();
    expect(removeButtons()).toHaveLength(1);
    expect(screen.getByText(/No wallet in this browser\? Choose HiveAuth/)).toBeTruthy();
  });

  it("linked, granted, server signing ON: Granted and Remove authority", async () => {
    await renderSettings(googleSettings("granted", "alice", true), googleSession("server"));
    expect(within(panel()!).getByText("Granted")).toBeTruthy();
    expect(removeButtons()).toHaveLength(1);
  });

  it("linked, status unknown (no node answered): Remove authority is still offered", async () => {
    await renderSettings(googleSettings("unknown"), googleSession("switched-off"));
    expect(removeButtons()).toHaveLength(1);
  });

  it("wallet session whose account granted: Remove authority, no Grant", async () => {
    await renderSettings(walletSettings("granted"), testSession("alice"));
    expect(removeButtons()).toHaveLength(1);
    expect(screen.queryByRole("button", { name: /Grant/ })).toBeNull();
    await renderSettings(walletSettings("missing"), testSession("alice"));
    expect(screen.queryByRole("button", { name: /Grant/ })).toBeNull();
  });

  it("unlinked but still granted: Remove authority for the unlinked account", async () => {
    m.unlink.mockResolvedValue({ success: true, data: { account: "alice", authority: "granted" } });
    const user = userEvent.setup();
    await renderSettings(googleSettings("granted", "alice", true), googleSession("switched-off"));
    await user.click(screen.getByRole("button", { name: "Unlink" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Unlink" }));
    await screen.findByText("@alice still trusts @hivebrapp");
    // The linked panel (still rendered until the page refreshes) and the unlinked one.
    expect(removeButtons().length).toBeGreaterThanOrEqual(1);
    const unlinkedCard = screen.getByText("@alice still trusts @hivebrapp").closest("section")!;
    expect(within(unlinkedCard).getByRole("button", { name: "Remove authority" })).toBeTruthy();
  });

  it("Remove builds the revoke, signs with the active key, and shows 'Not granted' without a reload", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await renderSettings(googleSettings("granted"), googleSession("switched-off"));
    await user.click(removeButtons()[0]);
    await waitFor(() => expect(chainMock.broadcastWithActiveKey).toHaveBeenCalledWith("alice", [REVOKE_OPERATION]));
    expect(m.prepareAuthorityChange).toHaveBeenCalledWith({ change: "revoke", account: "alice" });
    await vi.advanceTimersByTimeAsync(3_000);
    await waitFor(() => expect(within(panel()!).getByText("Not granted")).toBeTruthy());
    expect(m.confirmAuthorityChange).toHaveBeenCalledWith({ change: "revoke", account: "alice" });
    expect(m.router.refresh).toHaveBeenCalled();
    expect(removeButtons()).toHaveLength(0);
  });

  it("Remove without a connected wallet asks which wallet to use (HiveAuth for a phone)", async () => {
    chainMock.isWalletConnected.mockResolvedValue(false);
    const user = userEvent.setup();
    await renderSettings(googleSettings("granted"), googleSession("switched-off"));
    await user.click(removeButtons()[0]);
    await screen.findByText("Choose the wallet that holds the active key of @alice.");
    // The wallet rows get their buttons once availability is checked, a task after mount
    // (useWalletAvailability), so the intro can be on screen before them: wait for the button.
    expect(await screen.findByRole("button", { name: "Connect HiveAuth" })).toBeTruthy();
    expect(chainMock.broadcastWithActiveKey).not.toHaveBeenCalled();
  });
});
