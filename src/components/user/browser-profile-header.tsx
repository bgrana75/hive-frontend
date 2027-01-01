"use client";

import { useTranslations } from "next-intl";

import { ChainReadFailed } from "@/components/chain/chain-read-failed";
import { useChainRead } from "@/components/chain/use-chain-read";
import { NotBuiltNotice } from "@/components/shell/not-built-notice";
import { useDocumentTitle } from "@/components/shell/use-document-title";

import { ProfileHeaderContent, ProfileHeaderContentSkeleton } from "./profile-header";

/**
 * The profile header for a page whose chain reads the reader's browser makes (docs/HAFSQL_NOTES.md
 * §20): `bridge.get_profile` read from public Hive API nodes into the same `UserProfile`, shown by
 * the one `ProfileHeaderContent`. The account's own Hive Power is not read here. `setsTitle`: the
 * shell's tab title is the profile's, once read.
 */
export function BrowserProfileHeader({ account, setsTitle = false }: { account: string; setsTitle?: boolean }) {
  const profile = useChainRead(account, async () => {
    const { readProfile } = await import("@/client-chain/reads");
    return readProfile(account);
  });
  const t = useTranslations("Profile");
  // The profile shell has no title of its own (docs/HAFSQL_NOTES.md §20); a server page has its metadata's.
  useDocumentTitle(setsTitle && profile.status === "found" ? t("metaName", { displayName: profile.value.displayName, name: profile.value.name }) : null);
  if (profile.status === "loading") return <ProfileHeaderContentSkeleton />;
  if (profile.status === "failed") return <ChainReadFailed retry={profile.retry} />;
  if (profile.status === "missing") return <NotBuiltNotice feature="userNotFound" />;
  return <ProfileHeaderContent profile={profile.value} />;
}
