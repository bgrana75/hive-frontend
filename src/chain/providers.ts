import type { WalletProvider } from "@/domain/session/session";

/**
 * What each wallet needs in this browser, checked without loading Aioha (so the login list renders
 * at once). Keychain and Peak Vault are browser extensions that inject a global; Ledger needs
 * WebUSB (Chromium on desktop); HiveAuth works everywhere (a QR code, or a link to the wallet app
 * on the same phone).
 */
export type ProviderAvailability = "ready" | "not-installed" | "unsupported-browser";

interface WalletGlobals {
  hive_keychain?: unknown;
  peakvault?: unknown;
}

export function providerAvailability(provider: WalletProvider): ProviderAvailability {
  if (typeof window === "undefined") return "not-installed";
  const globals = window as Window & WalletGlobals;
  switch (provider) {
    case "keychain":
      return globals.hive_keychain ? "ready" : "not-installed";
    case "peakvault":
      return globals.peakvault ? "ready" : "not-installed";
    case "ledger":
      return "usb" in navigator ? "ready" : "unsupported-browser";
    case "hiveauth":
      return "ready";
  }
}

/** Where to get a wallet that is not installed. */
export const PROVIDER_INSTALL_URL: Partial<Record<WalletProvider, string>> = {
  keychain: "https://hive-keychain.com",
  peakvault: "https://vault.peakd.com",
};
