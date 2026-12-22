import type { KeyTypes, Providers } from "@aioha/aioha";

import { isWalletProvider, type WalletProvider } from "@/domain/session/session";
import type { ActiveOperation, PostingOperation } from "@/lib/hive-operations";

import { loadAioha } from "./aioha";
import { clearWalletPrompt, setWalletPrompt } from "./approval";
import { chainErrorFrom, type ChainResult } from "./errors";
import { providerAvailability } from "./providers";
import { createSubmitPosting, type SentTransaction, type SubmitPosting } from "./submit-posting";

/**
 * The single browser gateway for signing and broadcasting (CLAUDE.md §3, §7). Components and
 * `*.chain.ts` modules call these functions; nothing else imports Aioha. Every call shows the shared
 * "approve in your wallet" state (`approval.ts`) while the wallet prompt is open, and returns a
 * ChainResult with one of the codes in `errors.ts`, never throws.
 *
 * `submitPosting` is the ONE switch between the two ways a posting-level action is signed
 * (docs/AUTH.md §2): in the user's wallet, or by our server for users who granted the app account
 * posting authority. Components and entity `*.chain.ts` modules never choose themselves.
 */

export type { ChainErrorCode, ChainResult } from "./errors";
export type { SentTransaction, ServerSignResult } from "./submit-posting";
export type { ActiveOperation, PostingOperation } from "@/lib/hive-operations";
export { postingCustomJson } from "@/lib/hive-operations";
export { providerAvailability, PROVIDER_INSTALL_URL, type ProviderAvailability } from "./providers";
export { getIdleWalletPrompt, getWalletPrompt, subscribeWalletPrompt, type WalletPrompt } from "./approval";

/** Longest wait for a login signature (the user may need to unlock a wallet or find their phone). */
const LOGIN_TIMEOUT_MS = 3 * 60_000;
/** Longest wait for a transaction approval. */
const BROADCAST_TIMEOUT_MS = 2 * 60_000;
/** Ledger: posting-key paths (SLIP-48 role 4) for the first five accounts on the device. */
const LEDGER_POSTING_PATHS = [0, 1, 2, 3, 4].map((index) => `m/48'/13'/4'/${index}'/0'`);

const PROVIDER_ID: Record<WalletProvider, `${Providers}`> = {
  keychain: "keychain",
  hiveauth: "hiveauth",
  peakvault: "peakvault",
  ledger: "ledger",
};

const POSTING: `${KeyTypes}` = "posting";
const ACTIVE: `${KeyTypes}` = "active";

const TIMEOUT = Symbol("timeout");

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | typeof TIMEOUT> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise.finally(() => clearTimeout(timer)),
    new Promise<typeof TIMEOUT>((resolve) => {
      timer = setTimeout(() => resolve(TIMEOUT), ms);
    }),
  ]);
}

/** HiveAuth hands the app a `has://` link (QR code / deep link) while it waits for the phone. */
type HiveAuthWait = (payload: string, event: { expire?: number }) => void;

export interface WalletLoginProof {
  /** The signature over `message` (130 hex characters). */
  signature: string;
  /** The key the wallet says it signed with; informational, the server recovers it itself. */
  publicKey: string | null;
}

/**
 * Logs the wallet in to `account` by signing `message` (the server's challenge) with the posting key.
 * Any earlier wallet login in this browser is ended first, so the wallet and the new session agree.
 * Also the proof for linking a Hive account to a Google sign-in (same challenge, purpose "link").
 */
export async function walletLogin(
  provider: WalletProvider,
  account: string,
  message: string,
): Promise<ChainResult<WalletLoginProof>> {
  if (providerAvailability(provider) !== "ready") return { ok: false, error: "not-installed" };
  try {
    const { aioha } = await loadAioha();
    if (aioha.isLoggedIn()) await aioha.logoutAll();
    const onHiveAuth: HiveAuthWait = (payload, event) =>
      setWalletPrompt({ kind: "waiting", provider, purpose: "login", hiveAuthLink: payload, expiresAt: event.expire });
    aioha.on("hiveauth_login_request", onHiveAuth);
    setWalletPrompt({ kind: "waiting", provider, purpose: "login" });
    try {
      const result = await withTimeout(
        aioha.login(PROVIDER_ID[provider] as Providers, account, {
          msg: message,
          keyType: POSTING as KeyTypes,
          loginTitle: account,
          paths: provider === "ledger" ? LEDGER_POSTING_PATHS : undefined,
        }),
        LOGIN_TIMEOUT_MS,
      );
      if (result === TIMEOUT) return { ok: false, error: "timeout" };
      if (!result.success) return { ok: false, error: chainErrorFrom(result) };
      if (result.username !== account) {
        await aioha.logout();
        return { ok: false, error: "wrong-account" };
      }
      return { ok: true, value: { signature: result.result, publicKey: result.publicKey ?? null } };
    } finally {
      aioha.off("hiveauth_login_request", onHiveAuth);
      clearWalletPrompt();
    }
  } catch {
    return { ok: false, error: "failed" };
  }
}

/**
 * Connects the wallet to `account` without a server challenge (the signature is not used), so a
 * later `broadcastWithActiveKey` can ask it. For a Google user granting or revoking authority in a
 * browser where the wallet is not connected yet.
 */
export function connectWallet(provider: WalletProvider, account: string): Promise<ChainResult<WalletLoginProof>> {
  return walletLogin(provider, account, `Connect @${account} to ${window.location.host}`);
}

/** Whether the wallet in this browser is connected to `account` (no prompt; loads Aioha). */
export async function isWalletConnected(account: string): Promise<boolean> {
  try {
    const { aioha } = await loadAioha();
    return aioha.isLoggedIn() && aioha.getCurrentUser() === account;
  } catch {
    return false;
  }
}

/**
 * Signs an arbitrary message with the logged-in wallet's posting key (the Google link proof will
 * use it). The wallet must be logged in to `account`.
 */
export async function signMessage(account: string, message: string): Promise<ChainResult<string>> {
  return withConnectedWallet(account, "sign", async (aioha) => {
    const result = await aioha.signMessage(message, POSTING as KeyTypes);
    return result.success ? { ok: true, value: result.result } : { ok: false, error: chainErrorFrom(result) };
  });
}

const TX_ID = /^[0-9a-f]{40}$/i;

/**
 * Signs and broadcasts `operations` in one transaction with `account`'s posting key, in the wallet.
 * Returns the transaction id when the wallet reports one (null otherwise).
 */
export async function broadcast(account: string, operations: PostingOperation[]): Promise<ChainResult<SentTransaction>> {
  return signAndBroadcastInWallet(account, operations, POSTING);
}

/**
 * Signs and broadcasts `operations` with `account`'s ACTIVE key, always in the user's own wallet
 * (granting or revoking the app account's posting authority; later tips and transfers).
 */
export async function broadcastWithActiveKey(account: string, operations: ActiveOperation[]): Promise<ChainResult<SentTransaction>> {
  return signAndBroadcastInWallet(account, operations, ACTIVE);
}

/** The ONE switch between wallet and server signing for posting-level actions (submit-posting.ts). */
export const submitPosting: SubmitPosting = createSubmitPosting({ broadcast, isWalletConnected });

async function signAndBroadcastInWallet(
  account: string,
  operations: (PostingOperation | ActiveOperation)[],
  keyType: `${KeyTypes}`,
): Promise<ChainResult<SentTransaction>> {
  return withConnectedWallet(account, "broadcast", async (aioha) => {
    const result = await aioha.signAndBroadcastTx(operations, keyType as KeyTypes);
    if (!result.success) return { ok: false, error: chainErrorFrom(result) };
    const txId = typeof result.result === "string" && TX_ID.test(result.result) ? result.result.toLowerCase() : null;
    return { ok: true, value: { txId } };
  });
}

type AiohaInstance = Awaited<ReturnType<typeof loadAioha>>["aioha"];

/** Runs `task` with the wallet logged in to `account`, the approval state shown, and a timeout. */
async function withConnectedWallet<T>(
  account: string,
  purpose: "sign" | "broadcast",
  task: (aioha: AiohaInstance) => Promise<ChainResult<T>>,
): Promise<ChainResult<T>> {
  try {
    const { aioha } = await loadAioha();
    if (!aioha.isLoggedIn()) return { ok: false, error: "not-connected" };
    if (aioha.getCurrentUser() !== account) return { ok: false, error: "wrong-account" };
    const provider = aioha.getCurrentProvider();
    setWalletPrompt({ kind: "waiting", provider: isWalletProvider(provider) ? provider : "keychain", purpose });
    try {
      const result = await withTimeout(task(aioha), BROADCAST_TIMEOUT_MS);
      return result === TIMEOUT ? { ok: false, error: "timeout" } : result;
    } finally {
      clearWalletPrompt();
    }
  } catch {
    return { ok: false, error: "failed" };
  }
}

/** Ends the wallet's login in this browser (HiveAuth also revokes its token). */
export async function walletLogout(): Promise<void> {
  try {
    const { aioha } = await loadAioha();
    if (aioha.isLoggedIn()) await aioha.logoutAll();
  } catch {
    // Nothing to undo: the server session is what counts, and it is already gone.
  }
}
