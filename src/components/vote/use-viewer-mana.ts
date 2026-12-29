"use client";

import { useEffect, useSyncExternalStore } from "react";

import { onPostingSent } from "@/domain/signing/posting.chain";
import { loadViewerMana } from "@/domain/vote/vote.actions";
import type { ViewerMana } from "@/domain/vote/vote";

import { createViewerManaStore, MANA_AFTER_POSTING_MS, MANA_REFRESH_MS } from "./viewer-mana-store";

/** The one store of this tab (viewer-mana-store.ts). */
const store = createViewerManaStore({
  load: async () => {
    const result = await loadViewerMana();
    if (!result.success) throw new Error(result.error);
    return result.data;
  },
});

const visible = () => document.visibilityState === "visible";

/**
 * The session account's resource bars, kept fresh by the rules in viewer-mana-store.ts. Call it
 * once, where the bars are owned (the account menu); null for no account, before the first read,
 * or when it failed.
 */
export function useViewerMana(account: string | null): ViewerMana | null {
  const mana = useSyncExternalStore(
    store.subscribe,
    () => (account ? store.get(account) : null),
    () => null,
  );

  useEffect(() => {
    if (!account) return;
    if (visible()) void store.refresh(account);
    const timer = setInterval(() => {
      if (visible()) void store.refresh(account);
    }, MANA_REFRESH_MS);
    const onVisibility = () => {
      if (visible()) void store.refresh(account);
    };
    document.addEventListener("visibilitychange", onVisibility);
    const pending = new Set<ReturnType<typeof setTimeout>>();
    const stopListening = onPostingSent(() => {
      const wait = setTimeout(() => {
        pending.delete(wait);
        void store.refresh(account, true);
      }, MANA_AFTER_POSTING_MS);
      pending.add(wait);
    });
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      stopListening();
      pending.forEach(clearTimeout);
    };
  }, [account]);

  return mana;
}
