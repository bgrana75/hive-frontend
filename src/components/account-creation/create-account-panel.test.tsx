// @vitest-environment jsdom
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CreationStatus } from "@/domain/account-creation/account-creation";
import { renderWithApp, testServerSession } from "@/test/app-providers";

import { Button } from "@/components/ui/button";

import { AccountKeysCard } from "./account-keys-card";
import { CREATION_POLL_MS, CreateAccountPanel, type CreateAccountDeps } from "./create-account-panel";

/**
 * The new account page (docs/AUTH.md §10): the explanation and consent, the name checked in the
 * browser first and then on the server, the refusals, the queue with polling, and the switch of
 * the session once the account exists. Also the Account keys card and the wallet's custodial gate.
 */

vi.mock("@/domain/account-creation/account-creation.actions", () => ({
  getMyAccountCreation: vi.fn(),
  checkAccountName: vi.fn(),
  requestNewAccount: vi.fn(),
  cancelNewAccount: vi.fn(),
  confirmCreatedAccount: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn() }), usePathname: () => "/settings/new-account" }));
vi.mock("@/domain/session/session.actions", () => ({ refreshViewer: vi.fn(), logout: vi.fn(), logoutEverywhere: vi.fn() }));
vi.mock("@/domain/signing/posting.actions", () => ({ signPosting: vi.fn(), recordPosting: vi.fn() }));
vi.mock("@/domain/vote/vote.actions", () => ({ loadVoteContext: vi.fn(), saveVotePreferences: vi.fn() }));
vi.mock("@/chain", async () => (await import("@/test/chain-mock")).chainMock);
vi.mock("@/components/ui/toast", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

const queued = (state: "waiting" | "creating", position = 3): CreationStatus => ({
  kind: "queued",
  account: "newbie",
  state,
  position,
  wait: { kind: "days", days: 2 },
  requestedAt: "2026-12-23T10:00:00.000Z",
});

function fakeDeps(overrides: Partial<CreateAccountDeps> = {}): CreateAccountDeps {
  return {
    status: vi.fn(async () => ({ success: true as const, data: queued("waiting") })),
    check: vi.fn(async ({ name }: { name: string }) => ({ success: true as const, data: { available: true as const, name } })),
    request: vi.fn(async () => ({ success: true as const, data: queued("waiting") })),
    cancel: vi.fn(async () => ({ success: true as const, data: { kind: "eligible" as const } })),
    confirm: vi.fn(async () => ({ success: true as const, data: undefined })),
    refresh: vi.fn(async () => ({ success: false as const, error: "forbidden-origin" })),
    ...overrides,
  };
}

const OPEN = "open";

beforeEach(() => vi.useRealTimers());
afterEach(() => vi.useRealTimers());

describe("CreateAccountPanel", () => {
  it("explains custody, checks the name locally then on the server, and needs the consent", async () => {
    const deps = fakeDeps();
    const user = userEvent.setup();
    await renderWithApp(<CreateAccountPanel initial={{ kind: "eligible" }} recentSignIn deps={deps} />);
    expect(screen.getByText(/keeps the account's keys safe for you/)).toBeTruthy();
    const field = screen.getByLabelText(/Account name/);

    await user.type(field, "ab");
    expect(screen.getByText("Too short: at least 3 characters.")).toBeTruthy();
    await user.clear(field);
    await user.type(field, "hivebr-news");
    expect(screen.getByText(/This name is reserved/)).toBeTruthy();
    expect(deps.check).not.toHaveBeenCalled();

    await user.clear(field);
    await user.type(field, "newbie");
    await waitFor(() => expect(screen.getByText("@newbie is available.")).toBeTruthy());
    expect(deps.check).toHaveBeenCalledWith({ name: "newbie" });

    await user.click(screen.getByRole("button", { name: "Create my account" }));
    expect(screen.getByRole("alert").textContent).toMatch(/Tick the box/);
    expect(deps.request).not.toHaveBeenCalled();

    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "Create my account" }));
    expect(deps.request).toHaveBeenCalledWith({ name: "newbie", consent: true });
    expect(await screen.findByText("You are in line for @newbie")).toBeTruthy();
    expect(screen.getByText("You are number 3 in line.")).toBeTruthy();
  });

  it("says when a name is taken and keeps the button disabled", async () => {
    const deps = fakeDeps({
      check: vi.fn(async () => ({ success: true as const, data: { available: false as const, reason: "taken" as const } })),
    });
    const user = userEvent.setup();
    await renderWithApp(<CreateAccountPanel initial={{ kind: "eligible" }} recentSignIn deps={deps} />);
    await user.type(screen.getByLabelText(/Account name/), "alice");
    expect(await screen.findByText("@alice is already taken.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Create my account" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("asks for a fresh Google confirmation before the form when the sign-in is old", async () => {
    await renderWithApp(<CreateAccountPanel initial={{ kind: "eligible" }} recentSignIn={false} deps={fakeDeps()} />);
    expect(screen.queryByLabelText(/Account name/)).toBeNull();
    expect(screen.getByText(/confirm with Google again/)).toBeTruthy();
  });

  it("shows why someone is not eligible", async () => {
    await renderWithApp(<CreateAccountPanel initial={{ kind: "unavailable", refusal: "not-gmail" }} recentSignIn deps={fakeDeps()} />);
    expect(screen.getByText(/only Gmail addresses/)).toBeTruthy();
    expect(screen.queryByLabelText(/Account name/)).toBeNull();
  });

  it("polls while waiting, then confirms the session once the account exists", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const deps = fakeDeps({
      status: vi
        .fn()
        .mockResolvedValueOnce({ success: true, data: queued("creating", 1) })
        .mockResolvedValue({ success: true, data: { kind: "created", account: "newbie" } }),
    });
    await renderWithApp(<CreateAccountPanel initial={queued("waiting")} recentSignIn deps={deps} />);
    expect(screen.getByRole("button", { name: "Leave the line" })).toBeTruthy();
    await act(async () => void (await vi.advanceTimersByTimeAsync(CREATION_POLL_MS.waiting)));
    expect(await screen.findByText("Your account is being created now.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Leave the line" })).toBeNull();
    await act(async () => void (await vi.advanceTimersByTimeAsync(CREATION_POLL_MS.creating)));
    expect(await screen.findByText("@newbie is ready")).toBeTruthy();
    await waitFor(() => expect(deps.confirm).toHaveBeenCalledTimes(1));
    expect(deps.refresh).toHaveBeenCalled();
  });

  it("leaves the line while waiting", async () => {
    const deps = fakeDeps();
    const user = userEvent.setup();
    await renderWithApp(<CreateAccountPanel initial={queued("waiting")} recentSignIn deps={deps} />);
    await user.click(screen.getByRole("button", { name: "Leave the line" }));
    expect(deps.cancel).toHaveBeenCalled();
    expect(await screen.findByLabelText(/Account name/)).toBeTruthy();
  });

  it("offers a new name after a failure", async () => {
    await renderWithApp(<CreateAccountPanel initial={{ kind: "failed", account: "newbie", reason: "name-taken" }} recentSignIn deps={fakeDeps()} />);
    expect(screen.getByText("Someone else got @newbie first. Choose another name.")).toBeTruthy();
    expect(screen.getByLabelText(/Account name/)).toBeTruthy();
  });
});

describe("custody in the UI", () => {
  it("the Account keys card says who holds the keys, with Claim disabled", async () => {
    await renderWithApp(<AccountKeysCard account="newbie" />);
    expect(screen.getByText("Held by HiveBR")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Claim my keys" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("the wallet dialog asks a custodial account to claim its keys first, and never connects a wallet", async () => {
    const { chainMock } = await import("@/test/chain-mock");
    const { useWalletActions } = await import("@/components/wallet/wallet-actions-provider");
    function Open() {
      const { open } = useWalletActions();
      return (
        <Button onClick={() => open({ kind: "transfer" })}>{OPEN}</Button>
      );
    }
    const user = userEvent.setup();
    await renderWithApp(<Open />, { session: { ...testServerSession("newbie"), custodial: true } });
    await user.click(screen.getByRole("button", { name: "open" }));
    expect(await screen.findByText("Claim your keys first")).toBeTruthy();
    expect(chainMock.isWalletConnected).not.toHaveBeenCalled();
  });
});
