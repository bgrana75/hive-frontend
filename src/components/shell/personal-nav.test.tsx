// @vitest-environment jsdom
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { AccountMenu } from "@/components/auth/account-menu";
import { renderWithApp, testSession } from "@/test/app-providers";

import { personalItems } from "./nav-items";
import { SideNav } from "./shell-nav";

/**
 * The reader's own wallet, one press away: in the left navigation (its own "You" group) and in the
 * account menu when logged in; nowhere when logged out, as Saved. Current on their own wallet page.
 */

const nav = vi.hoisted(() => ({ pathname: "/" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn() }),
  usePathname: () => nav.pathname,
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/domain/session/session.actions", () => ({}));
vi.mock("@/domain/signing/posting.actions", () => ({ signPosting: vi.fn(), recordPosting: vi.fn() }));
vi.mock("@/domain/vote/vote.actions", () => ({ loadVoteContext: vi.fn(), saveVotePreferences: vi.fn() }));
vi.mock("@/chain", async () => (await import("@/test/chain-mock")).chainMock);

describe("personalItems", () => {
  it("is empty logged out; logged in, the wallet links to the reader's own and is current only there", () => {
    expect(personalItems(null)).toEqual([]);
    const [wallet] = personalItems("alice");
    expect(wallet).toMatchObject({ href: "/@alice/wallet", label: "nav.wallet" });
    expect(wallet.matches("/@alice/wallet")).toBe(true);
    expect(wallet.matches("/@bob/wallet")).toBe(false);
    expect(wallet.matches("/@alice")).toBe(false);
    expect(wallet.matches("/wallet")).toBe(false);
  });
});

describe("the left navigation's Wallet", () => {
  it("is shown logged in, linking to the reader's wallet, and marked current on it", async () => {
    nav.pathname = "/@alice/wallet";
    await renderWithApp(<SideNav />, { session: testSession("alice") });
    const link = within(screen.getByRole("navigation", { name: "Browse" })).getByRole("link", { name: "Wallet" });
    expect(link.getAttribute("href")).toBe("/@alice/wallet");
    expect(link.getAttribute("aria-current")).toBe("page");
    expect(screen.getByText("You")).toBeTruthy();
  });

  it("is not current on someone else's wallet", async () => {
    nav.pathname = "/@bob/wallet";
    await renderWithApp(<SideNav />, { session: testSession("alice") });
    expect(screen.getByRole("link", { name: "Wallet" }).getAttribute("aria-current")).toBeNull();
  });

  it("is not shown logged out", async () => {
    nav.pathname = "/";
    await renderWithApp(<SideNav />);
    expect(screen.queryByRole("link", { name: "Wallet" })).toBeNull();
    expect(screen.queryByText("You")).toBeNull();
  });
});

describe("the account menu's Wallet", () => {
  it("links to the reader's own wallet, after Profile", async () => {
    const user = userEvent.setup();
    await renderWithApp(<AccountMenu />, { session: testSession("alice") });
    await user.click(await screen.findByRole("button", { name: /alice/ }));
    const items = (await screen.findAllByRole("menuitem")).map((item) => item.textContent);
    expect(items.slice(0, 3)).toEqual(["Your profile", "Wallet", "Saved"]);
    expect(screen.getByRole("menuitem", { name: "Wallet" }).getAttribute("href")).toBe("/@alice/wallet");
  });
});
