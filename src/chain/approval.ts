import type { WalletProvider } from "@/domain/session/session";

/**
 * The shared "approve in your wallet" state (CLAUDE.md §7): set by the gateway while a wallet
 * prompt is open, read by the one WalletApproval overlay and by the login panel (which shows the
 * HiveAuth QR code). A tiny external store for `useSyncExternalStore`.
 */
export type WalletPrompt =
  | { kind: "idle" }
  | {
      kind: "waiting";
      provider: WalletProvider;
      purpose: "login" | "sign" | "broadcast";
      /** HiveAuth: the `has://` link to open in the wallet app, or show as a QR code (login only). */
      hiveAuthLink?: string;
      /** HiveAuth: when the request expires (ms since epoch). */
      expiresAt?: number;
    };

const IDLE: WalletPrompt = { kind: "idle" };
let current: WalletPrompt = IDLE;
const listeners = new Set<() => void>();

export function setWalletPrompt(next: WalletPrompt) {
  current = next;
  for (const listener of listeners) listener();
}

export const clearWalletPrompt = () => setWalletPrompt(IDLE);

export function subscribeWalletPrompt(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const getWalletPrompt = () => current;
export const getIdleWalletPrompt = () => IDLE;
