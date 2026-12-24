// @vitest-environment jsdom
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LOCALES } from "@/i18n/locales";
import { renderWithApp, testSession } from "@/test/app-providers";
import en from "../../../messages/en.json";

import { LanguageSelect } from "./language-select";
import { LanguageSettings } from "./language-settings";
import { LocaleSync } from "./locale-sync";

/**
 * The language setting (docs/I18N.md §2): "Automatic" is the default and stores nothing; only an
 * explicit pick fixes the language; the settings card shows the word "Language" once.
 */

const toast = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ toast }));
const nav = vi.hoisted(() => ({ pathname: "/snaps" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn() }),
  usePathname: () => nav.pathname,
}));
vi.mock("@/domain/session/session.actions", () => ({}));
vi.mock("@/domain/signing/posting.actions", () => ({ signPosting: vi.fn(), recordPosting: vi.fn() }));
vi.mock("@/domain/vote/vote.actions", () => ({ loadVoteContext: vi.fn(), saveVotePreferences: vi.fn() }));
vi.mock("@/domain/content/content-preference.actions", () => ({ saveContentPreferences: vi.fn() }));
vi.mock("@/chain", async () => (await import("@/test/chain-mock")).chainMock);

const assign = vi.fn();
const reload = vi.fn();
const realLocation = window.location;

const cookie = () => document.cookie.split("; ").find((entry) => entry.startsWith("NEXT_LOCALE="));
const setCookie = (value: string) => (document.cookie = `NEXT_LOCALE=${value}; path=/`);

beforeEach(() => {
  Object.defineProperty(window, "location", {
    configurable: true,
    value: { protocol: "http:", origin: "http://localhost", search: "", hash: "", href: "http://localhost/snaps", assign, reload },
  });
  Object.defineProperty(navigator, "languages", { configurable: true, value: ["pt-BR", "en"] });
  nav.pathname = "/snaps";
});

afterEach(() => {
  document.cookie = "NEXT_LOCALE=; path=/; max-age=0";
  Object.defineProperty(window, "location", { configurable: true, value: realLocation });
  vi.clearAllMocks();
});

const choose = async (name: string | RegExp) => {
  const user = userEvent.setup();
  await user.click(screen.getByRole("combobox", { name: "Language" }));
  await user.click(await screen.findByRole("option", { name }));
};

describe("LanguageSelect", () => {
  it("offers Automatic first, naming the language it gives, and selects it when nothing was picked", async () => {
    await renderWithApp(<LanguageSelect />);
    const select = screen.getByRole("combobox", { name: "Language" });
    // The page was rendered in English with no choice: Automatic gave English.
    expect(select.textContent).toContain("Automatic: English");
    const user = userEvent.setup();
    await user.click(select);
    const options = await screen.findAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual(["Automatic: English", ...LOCALES.map((locale) => en.Language.names[locale])]);
  });

  it("logged out, an explicit pick writes the cookie and reloads; nothing is saved", async () => {
    const save = vi.fn(async () => ({ success: true }));
    await renderWithApp(<LanguageSelect actions={{ save }} />);
    await choose("Português (Brasil)");
    expect(cookie()).toBe("NEXT_LOCALE=pt-BR");
    expect(assign).toHaveBeenCalledWith("http://localhost/snaps");
    expect(save).not.toHaveBeenCalled();
  });

  it("reloads the same page without its language prefix, query and hash kept", async () => {
    nav.pathname = "/es/snaps";
    Object.assign(window.location, { search: "?app=peak", hash: "#top" });
    await renderWithApp(<LanguageSelect />);
    await choose("English");
    expect(assign).toHaveBeenCalledWith("http://localhost/snaps?app=peak#top");
  });

  it("logged out, Automatic removes the cookie so the browser's language decides", async () => {
    setCookie("pt-BR");
    await renderWithApp(<LanguageSelect actions={{ save: vi.fn() }} />);
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Language" }).textContent).toContain("Português (Brasil)"));
    // An explicit choice is set, so Automatic names what this browser prefers.
    await choose("Automatic: Português (Brasil)");
    expect(cookie()).toBeUndefined();
    expect(assign).toHaveBeenCalled();
  });

  it("logged in, Automatic clears the saved choice (null) before the cookie", async () => {
    setCookie("en");
    const save = vi.fn(async () => ({ success: true }));
    await renderWithApp(<LanguageSelect actions={{ save }} />, {
      session: testSession("alice"),
      postingDeps: { fetchPreferences: async () => ({ hideAutomated: true, locale: "en" }) },
    });
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Language" }).textContent).toContain("English"));
    await choose(/^Automatic/);
    await waitFor(() => expect(save).toHaveBeenCalledWith({ locale: null }));
    expect(cookie()).toBeUndefined();
  });

  it("a failed save changes nothing and says so", async () => {
    const save = vi.fn(async () => ({ success: false }));
    await renderWithApp(<LanguageSelect actions={{ save }} />, {
      session: testSession("alice"),
      postingDeps: { fetchPreferences: async () => ({ hideAutomated: true, locale: null }) },
    });
    await choose("Português (Brasil)");
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(cookie()).toBeUndefined();
    expect(assign).not.toHaveBeenCalled();
  });
});

describe("LanguageSettings", () => {
  it("shows the word Language once: the card title names the select", async () => {
    await renderWithApp(<LanguageSettings />);
    expect(screen.getAllByText("Language")).toHaveLength(1);
    expect(screen.getByRole("combobox", { name: "Language" })).toBeTruthy();
  });
});

describe("LocaleSync", () => {
  it("a saved language reaches the cookie, and the page reloads in it", async () => {
    await renderWithApp(<LocaleSync />, {
      session: testSession("alice"),
      postingDeps: { fetchPreferences: async () => ({ hideAutomated: true, locale: "pt-BR" }) },
    });
    await waitFor(() => expect(cookie()).toBe("NEXT_LOCALE=pt-BR"));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("no saved language: a cookie left on this device goes, and the browser's language decides", async () => {
    setCookie("en");
    await renderWithApp(<LocaleSync />, {
      session: testSession("alice"),
      postingDeps: { fetchPreferences: async () => ({ hideAutomated: true, locale: null }) },
    });
    await waitFor(() => expect(cookie()).toBeUndefined());
    // Rendered in English; this browser prefers pt-BR.
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("a failed read never clears the cookie (the defaults are not the account's choice)", async () => {
    setCookie("pt-BR");
    await renderWithApp(<LocaleSync />, { session: testSession("alice"), postingDeps: { fetchPreferences: async () => null } });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(cookie()).toBe("NEXT_LOCALE=pt-BR");
    expect(reload).not.toHaveBeenCalled();
  });

  it("a URL naming its language is left alone", async () => {
    nav.pathname = "/pt-BR/snaps";
    setCookie("en");
    await renderWithApp(<LocaleSync />, {
      session: testSession("alice"),
      postingDeps: { fetchPreferences: async () => ({ hideAutomated: true, locale: null }) },
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(cookie()).toBe("NEXT_LOCALE=en");
  });

  it("logged out it does nothing", async () => {
    setCookie("pt-BR");
    await renderWithApp(<LocaleSync />);
    expect(cookie()).toBe("NEXT_LOCALE=pt-BR");
  });
});
