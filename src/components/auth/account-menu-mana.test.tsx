// @vitest-environment jsdom
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderWithApp, testSession } from "@/test/app-providers";

import { AccountMenu } from "./account-menu";

/** The resource bars under the account menu's avatar, its tooltip and the block at the top of the menu. */

const vote = vi.hoisted(() => ({ loadVoteContext: vi.fn(), saveVotePreferences: vi.fn(), loadViewerMana: vi.fn() }));
vi.mock("@/domain/vote/vote.actions", () => vote);
vi.mock("@/domain/session/session.actions", () => ({ startWalletLogin: vi.fn(), completeWalletLogin: vi.fn(), logout: vi.fn(), logoutEverywhere: vi.fn() }));
vi.mock("@/domain/signing/posting.actions", () => ({ signPosting: vi.fn(), recordPosting: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/chain", async () => (await import("@/test/chain-mock")).chainMock);

/** A last update in the future counts as now, so the levels stay put while the test runs. */
const frozen = (currentMana: number) => ({ currentMana, lastUpdate: Date.now() / 1000 + 3_600, max: 1_000_000 });

beforeEach(() => vi.clearAllMocks());

describe("AccountMenu resource bars", () => {
  it("logged in: two bars under the avatar, exact values on hover and at the top of the menu, which still opens on click", async () => {
    vote.loadViewerMana.mockResolvedValue({ success: true, data: { voting: frozen(874_200), rc: frozen(631_000) } });
    const user = userEvent.setup();
    const { container } = await renderWithApp(<AccountMenu />, { session: testSession("carol") });
    await waitFor(() => expect(container.querySelectorAll('[data-slot="mana-bars"] [data-slot="meter"]')).toHaveLength(2));
    expect(vote.loadViewerMana).toHaveBeenCalledTimes(1);

    const trigger = screen.getByRole("button", { name: "Account menu for @carol" });
    await user.hover(trigger);
    const tooltip = await screen.findByText("Voting power 87.42%");
    expect(tooltip).toBeTruthy();
    expect(screen.getByText("Resource Credits 63.10%")).toBeTruthy();

    await user.click(trigger);
    expect(await screen.findByRole("menuitem", { name: "Your profile" })).toBeTruthy();
    expect(screen.getByRole("meter", { name: "Voting power" }).getAttribute("aria-valuenow")).toBe("87.42");
    expect(screen.getByRole("meter", { name: "Resource Credits" }).getAttribute("aria-valuenow")).toBe("63.1");
    expect(screen.getByText("Full in 16h")).toBeTruthy();
  });

  it("a low bar turns destructive", async () => {
    vote.loadViewerMana.mockResolvedValue({ success: true, data: { voting: frozen(120_000), rc: frozen(80_000) } });
    const { container } = await renderWithApp(<AccountMenu />, { session: testSession("dave") });
    await waitFor(() => expect(container.querySelectorAll('[data-slot="mana-bars"] [data-tone="low"]')).toHaveLength(2));
  });

  it("a failed read renders nothing (no bars, no tooltip, no block)", async () => {
    vote.loadViewerMana.mockResolvedValue({ success: false, error: "unavailable" });
    const user = userEvent.setup();
    const { container } = await renderWithApp(<AccountMenu />, { session: testSession("erin") });
    await waitFor(() => expect(vote.loadViewerMana).toHaveBeenCalled());
    expect(container.querySelector('[data-slot="mana-bars"]')).toBeNull();
    await user.click(screen.getByRole("button", { name: "Account menu for @erin" }));
    expect(await screen.findByRole("menuitem", { name: "Your profile" })).toBeTruthy();
    expect(screen.queryByRole("meter")).toBeNull();
  });

  it("logged out: nothing read, nothing rendered", async () => {
    const { container } = await renderWithApp(<AccountMenu />);
    expect(await screen.findByRole("button", { name: "Log in" })).toBeTruthy();
    expect(container.querySelector('[data-slot="mana-bars"]')).toBeNull();
    expect(vote.loadViewerMana).not.toHaveBeenCalled();
  });
});
