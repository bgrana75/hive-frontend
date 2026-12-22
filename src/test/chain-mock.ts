import { vi } from "vitest";

import { getIdleWalletPrompt, getWalletPrompt, setWalletPrompt, subscribeWalletPrompt } from "@/chain/approval";
import type { ProviderAvailability } from "@/chain/providers";
import { createSubmitPosting } from "@/chain/submit-posting";
import type { WalletProvider } from "@/domain/session/session";
import { postingCustomJson } from "@/lib/hive-operations";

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

const broadcast = vi.fn();
const isWalletConnected = vi.fn<(account: string) => Promise<boolean>>(async () => false);

export const chainMock = {
  walletLogin: vi.fn(),
  signMessage: vi.fn(),
  broadcast,
  broadcastWithActiveKey: vi.fn(),
  connectWallet: vi.fn(),
  isWalletConnected,
  /** The real switch, over the fake wallet above (so both signing modes can be tested). */
  submitPosting: createSubmitPosting({ broadcast: (...args) => broadcast(...args), isWalletConnected: (account) => isWalletConnected(account) }),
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
