"use client";

import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty";

import { useLoginDialog } from "./login-dialog";

/**
 * The state of a profile section the server reads only for signed-in readers and the reader's
 * browser does not read yet (the Comments and Wallet tabs for anonymous readers, docs/HAFSQL_NOTES.md
 * §20): no chain read, and Log in, which opens the one login dialog and shows the section after.
 */
export function SignInToSee() {
  const t = useTranslations("ChainRead.signInToSee");
  const openLogin = useLoginDialog();
  return (
    <div className="px-3 sm:px-0">
      <EmptyState title={t("title")} description={t("description")} action={<Button onClick={() => openLogin()}>{t("login")}</Button>} />
    </div>
  );
}
