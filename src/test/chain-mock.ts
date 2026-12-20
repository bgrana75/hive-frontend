import { vi } from "vitest";

import { getIdleWalletPrompt, getWalletPrompt, setWalletPrompt, subscribeWalletPrompt } from "@/chain/approval";
import { postingCustomJson } from "@/chain/operations";
import type { ProviderAvailability } from "@/chain/providers";
import type { WalletProvider } from "@/domain/session/session";

/**
 * A stand-in for the `@/chain` gateway in component tests: the real "approve in your wallet" store,
 * fake wallets. Use with `vi.mock("@/chain", async () => (await import("@/test/chain-mock")).chainMock)`
 * and drive `chainMock.walletLogin` / `chainMock.broadcast` per test.
 */
export const availability: Record<WalletProvider, ProviderAvailability> = {
  keychain: "ready",
  hiveauth: "ready",
  peakvault: "not-installed",
  ledger: "unsupported-browser",
};

export const chainMock = {
  walletLogin: vi.fn(),
  signMessage: vi.fn(),
  broadcast: vi.fn(),
  walletLogout: vi.fn(async () => {}),
  providerAvailability: (provider: WalletProvider) => availability[provider],
  PROVIDER_INSTALL_URL: { keychain: "https://hive-keychain.com", peakvault: "https://vault.peakd.com" },
  postingCustomJson,
  getIdleWalletPrompt,
  getWalletPrompt,
  subscribeWalletPrompt,
  /** Test helper: what the gateway does while a wallet prompt is open. */
  setWalletPrompt,
};
