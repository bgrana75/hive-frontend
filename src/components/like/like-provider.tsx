"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";

import type { ChainErrorCode } from "@/chain";
import { useLoginDialog } from "@/components/auth/login-dialog";
import { useSession } from "@/components/auth/session-provider";
import { toast } from "@/components/ui/toast";
import { contentKey } from "@/domain/content/content";
import type { LikeTarget, LikeViewerState } from "@/domain/like/like";
import { recordLikes } from "@/domain/like/like.actions";
import { routes } from "@/config/routes";
import { sendLikes } from "@/domain/like/like.chain";
import { displayedLike } from "@/domain/like/like-queue";

import { createLikeStore, type LikeSender, type LikeStore, type LikeStoreDeps } from "./like-store";

const LikeStoreContext = createContext<LikeStore | null>(null);

/** Reads the viewer's like state for a page of items from `/api/likes/state` (one request). */
async function fetchViewerStates(targets: LikeTarget[]): Promise<Record<string, LikeViewerState> | null> {
  const response = await fetch("/api/likes/state", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ targets }),
    cache: "no-store",
  });
  if (!response.ok) return null;
  const body: unknown = await response.json();
  return typeof body === "object" && body !== null && "states" in body ? (body.states as Record<string, LikeViewerState>) : null;
}

/** Errors after which the wallet must be connected again: the toast offers to log in. */
const RECONNECT: ReadonlySet<ChainErrorCode> = new Set(["not-connected", "wrong-account"]);
/** Server-signing errors the settings page explains and fixes (grant again, see the status). */
const SETTINGS: ReadonlySet<ChainErrorCode> = new Set(["authority-missing", "server-signing-off"]);

/**
 * One like store for the page (src/components/like/like-store.ts), wired to the real gateway: the
 * one switch that sends likes (src/domain/like/like.chain.ts: the wallet, or our server for
 * sessions it signs for), the pending-like Server Action and the viewer state endpoint. Follows the
 * session: a new viewer reloads the hearts. `deps` replaces the wiring in tests.
 */
export function LikeStoreProvider({ children, deps }: { children: ReactNode; deps?: Partial<LikeStoreDeps> }) {
  const t = useTranslations("Like");
  const session = useSession();
  const openLogin = useLoginDialog();
  const router = useRouter();
  const [store] = useState(() =>
    createLikeStore({
      fetchStates: fetchViewerStates,
      broadcast: sendLikes,
      record: (intents, txId) => recordLikes({ intents, txId }),
      onError: (error) => {
        if (error === "cancelled") toast(t("errors.cancelled"), { id: "like-error" });
        else if (RECONNECT.has(error)) {
          toast.error(t(`errors.${error}`), { id: "like-error", action: { label: t("reconnect"), onClick: () => openLogin() } });
        } else if (SETTINGS.has(error)) {
          toast.error(t(`errors.${error}`), {
            id: "like-error",
            action: { label: t("openSettings"), onClick: () => router.push(routes.settings()) },
          });
        } else toast.error(t(`errors.${error}`), { id: "like-error" });
      },
      ...deps,
    }),
  );
  useEffect(() => {
    // The store sends with the session of the moment (its signing mode can change after a grant).
    if (session !== undefined) store.setSender(session ? { account: session.account, signing: session.signing } : null);
  }, [session, store]);
  return <LikeStoreContext value={store}>{children}</LikeStoreContext>;
}

/**
 * A heart wired to the store: what it shows (optimistic, then the viewer's real state) and the
 * tap handler. Logged out, a tap opens the login dialog and the like is sent after login.
 */
export function useLike(target: LikeTarget, renderedCount: number) {
  const store = useContext(LikeStoreContext);
  if (!store) throw new Error("useLike needs a LikeStoreProvider");
  const { author, permlink } = target;
  const key = contentKey(author, permlink);
  useEffect(() => store.register({ author, permlink }, renderedCount), [store, author, permlink, renderedCount]);
  const item = useSyncExternalStore(
    (listener) => store.subscribe(key, listener),
    () => store.get(key),
    () => undefined,
  );
  const shown = item ? displayedLike(item) : { liked: false, count: renderedCount };
  return {
    liked: shown.liked,
    count: shown.count,
    pending: item?.phase === "sending",
    toggle: (sender: LikeSender) => store.toggle(key, sender),
  };
}
