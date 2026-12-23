"use server";

import { updateTag } from "next/cache";
import { z } from "zod";

import { isAccountName } from "@/domain/content/hive-identifiers";
import { hitRateLimit } from "@/domain/rate-limit/rate-limit.data";
import type { ActionResult } from "@/domain/session/session";
import { authorizeAction } from "@/domain/session/session.data";
import { createLogger } from "@/server/logger";

import { isHistoryCursor, isHistoryFilter, walletTag, type HistoryPage, type WalletBalances } from "./wallet";
import { accountExists, getWallet, getWalletHistory } from "./wallet.data";

const log = createLogger("wallet.actions");

/**
 * Re-reads the session account's wallet after one of its own transactions (the cached balances
 * and history expire at once; Next.js re-renders the page in the response). The account comes from
 * the session, never from the input.
 */
export async function refreshWallet(): Promise<ActionResult> {
  const auth = await authorizeAction();
  if (!auth.ok) return { success: false, error: auth.error };
  const { account } = auth.session;
  try {
    if (!(await hitRateLimit("walletRefresh", `account:${account}`)).allowed) return { success: false, error: "rate-limited" };
    updateTag(walletTag(account));
    return { success: true, data: undefined };
  } catch (error) {
    log.error(`refreshWallet failed: ${error instanceof Error ? error.name : "unknown"}`);
    return { success: false, error: "unavailable" };
  }
}

/** The session account's own wallet, for the action dialogs opened outside the wallet page (Tip). */
export async function loadMyWallet(): Promise<ActionResult<WalletBalances>> {
  const auth = await authorizeAction();
  if (!auth.ok) return { success: false, error: auth.error };
  const { account } = auth.session;
  try {
    if (!(await hitRateLimit("walletRead", `account:${account}`)).allowed) return { success: false, error: "rate-limited" };
    const wallet = await getWallet(account);
    return wallet ? { success: true, data: wallet } : { success: false, error: "unavailable" };
  } catch (error) {
    log.error(`loadMyWallet failed: ${error instanceof Error ? error.name : "unknown"}`);
    return { success: false, error: "unavailable" };
  }
}

/** Whether `name` is an existing Hive account (the transfer and power-up forms ask before the review step). */
export async function checkAccountExists(name: string): Promise<ActionResult<{ exists: boolean }>> {
  const auth = await authorizeAction();
  if (!auth.ok) return { success: false, error: auth.error };
  if (typeof name !== "string" || !isAccountName(name)) return { success: true, data: { exists: false } };
  try {
    if (!(await hitRateLimit("walletRecipientCheck", `account:${auth.session.account}`)).allowed) return { success: false, error: "rate-limited" };
    return { success: true, data: { exists: await accountExists(name) } };
  } catch (error) {
    log.error(`checkAccountExists failed: ${error instanceof Error ? error.name : "unknown"}`);
    return { success: false, error: "unavailable" };
  }
}

const historyInput = z.object({
  account: z.string().refine(isAccountName),
  filter: z.string().refine(isHistoryFilter),
  cursor: z.string().refine(isHistoryCursor),
});

/**
 * The next (older) page of an account's financial history, for "Load more". Read-only and public
 * (balances and history are on chain): it returns the same cached pages the page itself reads.
 */
export async function loadMoreWalletHistory(account: string, filter: string, cursor: string): Promise<ActionResult<HistoryPage>> {
  const input = historyInput.safeParse({ account, filter, cursor });
  if (!input.success || !isHistoryFilter(input.data.filter)) return { success: false, error: "invalid-input" };
  try {
    return { success: true, data: await getWalletHistory(input.data.account, input.data.filter, input.data.cursor) };
  } catch (error) {
    log.error(`loadMoreWalletHistory failed: ${error instanceof Error ? error.name : "unknown"}`);
    return { success: false, error: "unavailable" };
  }
}
