// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";

import {
  INSTALL_BANNER,
  INSTALL_CAPTURE_SCRIPT,
  INSTALL_PROMPT_GLOBAL,
  installOfferOf,
  isIosDevice,
  isMobileDevice,
  nextVisitCount,
  showInstallBanner,
  type BannerFacts,
} from "./install-state";

const base: BannerFacts = { standalone: false, canPrompt: true, ios: false, walletBrowser: false, phone: true, dismissed: false, visits: INSTALL_BANNER.minVisits };

describe("the install offer", () => {
  it("uses the browser's prompt where there is one, the iOS steps on iPhone and iPad, else nothing", () => {
    expect(installOfferOf(base)).toBe("prompt");
    expect(installOfferOf({ ...base, canPrompt: false, ios: true })).toBe("ios");
    expect(installOfferOf({ ...base, canPrompt: false })).toBe("none");
  });

  it("is never offered in the installed app or inside a wallet's own browser", () => {
    expect(installOfferOf({ ...base, standalone: true })).toBe("none");
    expect(installOfferOf({ ...base, ios: true, standalone: true })).toBe("none");
    expect(installOfferOf({ ...base, walletBrowser: true })).toBe("none");
  });
});

describe("the phone banner", () => {
  it("shows from the third visit on phones, while an install is possible", () => {
    expect(showInstallBanner(base)).toBe(true);
    expect(showInstallBanner({ ...base, visits: INSTALL_BANNER.minVisits - 1 })).toBe(false);
    expect(showInstallBanner({ ...base, phone: false })).toBe(false);
    expect(showInstallBanner({ ...base, canPrompt: false })).toBe(false);
    expect(showInstallBanner({ ...base, canPrompt: false, ios: true })).toBe(true);
  });

  it("stays away once dismissed, and in the installed app", () => {
    expect(showInstallBanner({ ...base, dismissed: true })).toBe(false);
    expect(showInstallBanner({ ...base, standalone: true })).toBe(false);
  });

  it("counts a visit once per browser session", () => {
    expect(nextVisitCount(null, false)).toBe(1);
    expect(nextVisitCount("2", false)).toBe(3);
    expect(nextVisitCount("2", true)).toBe(2);
    expect(nextVisitCount("garbage", false)).toBe(1);
    expect(nextVisitCount(null, true)).toBe(1);
  });
});

describe("device facts", () => {
  it("recognises iPhone, iPad (also as a touch Mac) and not desktop Safari", () => {
    expect(isIosDevice("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", "iPhone", 5)).toBe(true);
    expect(isIosDevice("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", "MacIntel", 5)).toBe(true);
    expect(isIosDevice("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", "MacIntel", 0)).toBe(false);
    expect(isMobileDevice("Mozilla/5.0 (Linux; Android 15) Mobile", false)).toBe(true);
    expect(isMobileDevice("Mozilla/5.0 (Windows NT 10.0)", false)).toBe(false);
  });
});

describe("the head script", () => {
  afterEach(() => delete (window as unknown as Record<string, unknown>)[INSTALL_PROMPT_GLOBAL]);

  it("keeps the browser's install prompt for our entry instead of Chrome's mini-infobar", () => {
    new Function(INSTALL_CAPTURE_SCRIPT)();
    const event = new Event("beforeinstallprompt", { cancelable: true });
    let announced = false;
    window.addEventListener("app:installprompt", () => (announced = true), { once: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect((window as unknown as Record<string, unknown>)[INSTALL_PROMPT_GLOBAL]).toBe(event);
    expect(announced).toBe(true);
  });
});
