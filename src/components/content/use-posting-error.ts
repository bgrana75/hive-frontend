"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useCallback } from "react";

import type { ChainErrorCode } from "@/chain";
import { useLoginDialog } from "@/components/auth/login-dialog";
import { toast } from "@/components/ui/toast";
import { routes } from "@/config/routes";

/** What failed, for the message ("…, so your vote was not sent"). Keys of `Posting.what`. */
export type PostingSubject = "like" | "vote" | "comment" | "snap" | "edit" | "delete" | "follow" | "community" | "reblog" | "crossPost" | "post" | "save" | "notInterested" | "claim" | "profile";

/** Errors after which the wallet must be connected again: the toast offers to log in. */
const RECONNECT: ReadonlySet<ChainErrorCode> = new Set(["not-connected", "wrong-account"]);
/** Server-signing errors the settings page explains and fixes (grant again, see the status). */
const SETTINGS: ReadonlySet<ChainErrorCode> = new Set(["authority-missing", "server-signing-off"]);

/** The message for a failed posting action, for forms that show it in place (the post composer). */
export function usePostingErrorMessage(): (error: ChainErrorCode, subject: PostingSubject) => string {
  const t = useTranslations("Posting");
  return useCallback((error, subject) => t(`errors.${error}`, { what: t(`what.${subject}`) }), [t]);
}

/**
 * The one way a failed posting action is told to the user (like, vote, comment, follow, join): a
 * toast with the gateway error's message (src/chain/errors.ts), the action that fixes it when
 * there is one (log in again, Settings), and one toast per subject at a time.
 */
export function usePostingError(): (error: ChainErrorCode, subject: PostingSubject) => void {
  const t = useTranslations("Posting");
  const messageOf = usePostingErrorMessage();
  const openLogin = useLoginDialog();
  const router = useRouter();
  return useCallback(
    (error, subject) => {
      const id = `${subject}-error`;
      const message = messageOf(error, subject);
      if (error === "cancelled") toast(message, { id });
      else if (RECONNECT.has(error)) toast.error(message, { id, action: { label: t("reconnect"), onClick: () => openLogin() } });
      else if (SETTINGS.has(error)) {
        toast.error(message, { id, action: { label: t("openSettings"), onClick: () => router.push(routes.settings()) } });
      } else toast.error(message, { id });
    },
    [t, messageOf, openLogin, router],
  );
}
