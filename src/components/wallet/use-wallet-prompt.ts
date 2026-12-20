"use client";

import { useSyncExternalStore } from "react";

import { getIdleWalletPrompt, getWalletPrompt, subscribeWalletPrompt, type WalletPrompt } from "@/chain";

/** The shared "approve in your wallet" state from the chain gateway. */
export function useWalletPrompt(): WalletPrompt {
  return useSyncExternalStore(subscribeWalletPrompt, getWalletPrompt, getIdleWalletPrompt);
}
