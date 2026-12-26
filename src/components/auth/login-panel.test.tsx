// @vitest-environment jsdom
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { chainMock } from "@/test/chain-mock";
import { renderWithApp, testSession } from "@/test/app-providers";

import { AccountMenu } from "./account-menu";
import { LoginPanel } from "./login-panel";

const actions = vi.hoisted(() => ({
  startWalletLogin: vi.fn(),
  completeWalletLogin: vi.fn(),
  logout: vi.fn(),
  logoutEverywhere: vi.fn(),
}));
const router = vi.hoisted(() => ({ refresh: vi.fn(), replace: vi.fn() }));
vi.mock("@/domain/session/session.actions", () => actions);
vi.mock("@/domain/signing/posting.actions", () => ({ signPosting: vi.fn(), recordPosting: vi.fn() }));
vi.mock("@/domain/vote/vote.actions", () => ({ loadVoteContext: vi.fn(), saveVotePreferences: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/chain", async () => (await import("@/test/chain-mock")).chainMock);
const toast = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ toast }));

const MESSAGE = "localhost:3400 asks you to log in as @alice.";

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  actions.startWalletLogin.mockResolvedValue({ success: true, data: { message: MESSAGE } });
  chainMock.walletLogin.mockResolvedValue({ ok: true, value: { signature: "ab".repeat(65), publicKey: null } });
  actions.completeWalletLogin.mockResolvedValue({ success: true, data: testSession("alice") });
});

async function renderPanel(onSuccess = vi.fn()) {
  await renderWithApp(<LoginPanel onSuccess={onSuccess} />);
  // Wallet availability is checked after mount.
  await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
  return onSuccess;
}

const row = (provider: string) => document.querySelector(`[data-provider="${provider}"]`) as HTMLElement;

describe("LoginPanel", () => {
  it("shows each wallet's state in this browser: ready, not installed with a link, unsupported", async () => {
    await renderPanel();
    expect(within(row("keychain")).getByRole("button", { name: "Log in with Hive Keychain" })).toBeTruthy();
    expect(within(row("hiveauth")).getByRole("button", { name: "Log in with HiveAuth" })).toBeTruthy();
    expect(within(row("peakvault")).getByText("Not installed in this browser")).toBeTruthy();
    expect(within(row("peakvault")).getByRole("button", { name: /Get it/ }).getAttribute("href")).toBe("https://vault.peakd.com");
    expect(within(row("ledger")).getByText("Not available in this browser")).toBeTruthy();
  });

  it("ends with the line accepting the terms and the privacy notice, linking both", async () => {
    await renderPanel();
    const note = document.querySelector("[data-slot=legal-note]") as HTMLElement;
    expect(note.textContent).toBe("By continuing you accept the Terms of use and the Privacy notice.");
    expect(within(note).getByRole("link", { name: "Terms of use" }).getAttribute("href")).toBe("/terms");
    expect(within(note).getByRole("link", { name: "Privacy notice" }).getAttribute("href")).toBe("/privacy");
  });

  it("refuses an invalid username before asking the server", async () => {
    const user = userEvent.setup();
    await renderPanel();
    await user.type(screen.getByLabelText("Hive account"), "No Spaces");
    await user.tab();
    expect(screen.getByText("That is not a valid Hive username.")).toBeTruthy();
    expect((within(row("keychain")).getByRole("button") as HTMLButtonElement).disabled).toBe(true);
    expect(actions.startWalletLogin).not.toHaveBeenCalled();
  });

  it("logs in: challenge, wallet signature, verification; then the session is set and the page refreshes", async () => {
    const user = userEvent.setup();
    const onSuccess = await renderPanel();
    await user.type(screen.getByLabelText("Hive account"), "@Alice");
    await user.click(within(row("keychain")).getByRole("button"));
    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith(testSession("alice")));
    expect(actions.startWalletLogin).toHaveBeenCalledWith({ account: "alice", provider: "keychain" });
    expect(chainMock.walletLogin).toHaveBeenCalledWith("keychain", "alice", MESSAGE);
    expect(actions.completeWalletLogin).toHaveBeenCalledWith({ signature: "ab".repeat(65), provider: "keychain" });
    expect(router.refresh).toHaveBeenCalled();
    expect(window.localStorage.getItem("last-login-account")).toBe("alice");
  });

  it("shows the server's account errors under the field", async () => {
    actions.startWalletLogin.mockResolvedValue({ success: false, error: "account-not-found" });
    const user = userEvent.setup();
    await renderPanel();
    await user.type(screen.getByLabelText("Hive account"), "nobody");
    await user.click(within(row("keychain")).getByRole("button"));
    expect(await screen.findByText("There is no Hive account with that name.")).toBeTruthy();
    expect(chainMock.walletLogin).not.toHaveBeenCalled();
  });

  it("says so when the user cancels in the wallet, and does not create a session", async () => {
    chainMock.walletLogin.mockResolvedValue({ ok: false, error: "cancelled" });
    const user = userEvent.setup();
    await renderPanel();
    await user.type(screen.getByLabelText("Hive account"), "alice");
    await user.click(within(row("keychain")).getByRole("button"));
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "You cancelled the request in Hive Keychain.");
    expect(actions.completeWalletLogin).not.toHaveBeenCalled();
  });

  it("reports a signature the server rejects", async () => {
    actions.completeWalletLogin.mockResolvedValue({ success: false, error: "bad-signature" });
    const user = userEvent.setup();
    await renderPanel();
    await user.type(screen.getByLabelText("Hive account"), "alice");
    await user.click(within(row("hiveauth")).getByRole("button"));
    expect((await screen.findByRole("alert")).textContent).toContain("not from this account's posting key");
  });

  it("HiveAuth: shows the QR code and the open-in-app link while the phone is asked", async () => {
    let finish: (value: unknown) => void = () => {};
    chainMock.walletLogin.mockImplementation(
      () =>
        new Promise((resolve) => {
          chainMock.setWalletPrompt({ kind: "waiting", provider: "hiveauth", purpose: "login", hiveAuthLink: "has://auth_req/abc" });
          finish = resolve;
        }),
    );
    const user = userEvent.setup();
    await renderPanel();
    await user.type(screen.getByLabelText("Hive account"), "alice");
    await user.click(within(row("hiveauth")).getByRole("button"));
    expect(await screen.findByRole("img", { name: /QR code to approve this login/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Open the wallet app" }).getAttribute("href")).toBe("has://auth_req/abc");
    await act(async () => {
      chainMock.setWalletPrompt({ kind: "idle" });
      finish({ ok: false, error: "timeout" });
    });
    expect((await screen.findByRole("alert")).textContent).toBe("HiveAuth did not answer in time. Try again.");
  });
});

describe("AccountMenu", () => {
  it("logged out: a Log in button that opens the dialog", async () => {
    const user = userEvent.setup();
    await renderWithApp(<AccountMenu />);
    await user.click(screen.getByRole("button", { name: "Log in" }));
    expect(await screen.findByRole("dialog", { name: "Log in" })).toBeTruthy();
  });

  it("logged in: the avatar menu with profile and log out", async () => {
    actions.logout.mockResolvedValue({ success: true });
    const user = userEvent.setup();
    await renderWithApp(<AccountMenu />, { session: testSession("alice") });
    await user.click(screen.getByRole("button", { name: "Account menu for @alice" }));
    expect((await screen.findByRole("menuitem", { name: "Your profile" })).getAttribute("href")).toBe("/@alice");
    await user.click(screen.getByRole("menuitem", { name: "Log out" }));
    await waitFor(() => expect(actions.logout).toHaveBeenCalled());
    expect(chainMock.walletLogout).toHaveBeenCalled();
    expect(await screen.findByRole("button", { name: "Log in" })).toBeTruthy();
  });
});
