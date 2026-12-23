/**
 * When to offer "Install HiveBR" (docs/PWA.md §4). Pure rules, tested in `install-state.test.ts`;
 * the browser facts are gathered by `install-store.ts`.
 *
 * - Never while running as the installed app.
 * - Where the browser offers its own install prompt (`beforeinstallprompt`: Chrome, Edge, Samsung
 *   Internet), the entry opens it. On iPhone and iPad there is no such prompt: the entry shows the
 *   short "Share → Add to Home Screen" steps. Elsewhere (Firefox desktop, …) nothing is offered.
 * - Never inside a wallet's own browser (Hive Keychain's app on a phone): the installed app would
 *   lose the wallet that browser provides.
 * - The phone banner appears only after some engagement (the third visit), is never a popup, and
 *   once dismissed stays dismissed on this device. The Settings entry is always there while an
 *   install is possible.
 */

export type InstallOffer = "prompt" | "ios" | "none";

export interface InstallFacts {
  /** Running as the installed app (display-mode standalone, or iOS's `navigator.standalone`). */
  standalone: boolean;
  /** The browser handed us its install prompt (`beforeinstallprompt`), not yet used. */
  canPrompt: boolean;
  /** iPhone, iPad or iPod (including iPadOS, which reports itself as a Mac with touch). */
  ios: boolean;
  /** A wallet's in-app browser on a phone (Hive Keychain injects `hive_keychain`). */
  walletBrowser: boolean;
}

export interface BannerFacts extends InstallFacts {
  /** A phone-sized screen. */
  phone: boolean;
  /** The reader closed the banner before (remembered on this device). */
  dismissed: boolean;
  /** Visits so far on this device, the current one included. */
  visits: number;
}

export const INSTALL_BANNER = {
  /** The banner appears from this visit on (a visit is a browser session). */
  minVisits: 3,
} as const;

/** localStorage / sessionStorage keys. */
export const INSTALL_STORAGE = {
  dismissed: "pwa:install-dismissed",
  visits: "pwa:visits",
  /** sessionStorage: this session was already counted. */
  visitCounted: "pwa:visit-counted",
} as const;

/** The window property and event the head script uses to hand over an early `beforeinstallprompt`. */
export const INSTALL_PROMPT_GLOBAL = "__installPrompt";
export const INSTALL_PROMPT_EVENT = "app:installprompt";

/**
 * Runs in <head>: keeps the browser's install prompt for our own entry instead of Chrome's automatic
 * mini-infobar (no popup on a first visit), even if it fires before the page hydrates.
 */
export const INSTALL_CAPTURE_SCRIPT = `addEventListener("beforeinstallprompt",function(e){e.preventDefault();window[${JSON.stringify(
  INSTALL_PROMPT_GLOBAL,
)}]=e;dispatchEvent(new Event(${JSON.stringify(INSTALL_PROMPT_EVENT)}))})`;

/** What the install entry does here, if anything. */
export function installOfferOf(facts: InstallFacts): InstallOffer {
  if (facts.standalone || facts.walletBrowser) return "none";
  if (facts.canPrompt) return "prompt";
  if (facts.ios) return "ios";
  return "none";
}

/** Whether the one-time phone banner shows now. */
export function showInstallBanner(facts: BannerFacts): boolean {
  return facts.phone && !facts.dismissed && facts.visits >= INSTALL_BANNER.minVisits && installOfferOf(facts) !== "none";
}

/** The visit count after a page load: one more for the first page of a browser session. */
export function nextVisitCount(stored: string | null, countedThisSession: boolean): number {
  const current = Number.parseInt(stored ?? "", 10);
  const visits = Number.isFinite(current) && current > 0 ? current : 0;
  return countedThisSession ? Math.max(visits, 1) : visits + 1;
}

/** iPhone, iPod or iPad, from the browser's own description. iPadOS reports a Mac with a touch screen. */
export function isIosDevice(userAgent: string, platform: string, maxTouchPoints: number): boolean {
  return /iPhone|iPad|iPod/.test(userAgent) || (platform === "MacIntel" && maxTouchPoints > 1);
}

/** A phone or tablet browser, for the wallet-browser check (desktop Keychain works in an installed window). */
export function isMobileDevice(userAgent: string, ios: boolean): boolean {
  return ios || /Android|Mobile/.test(userAgent);
}
