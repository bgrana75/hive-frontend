"use client";

import { useTranslations } from "next-intl";

import { ChainReadFailed } from "@/components/chain/chain-read-failed";
import { useChainRead, type ChainRead } from "@/components/chain/use-chain-read";
import { useDocumentTitle } from "@/components/shell/use-document-title";
import type { UserProfile } from "@/domain/user/user";

import { useReportMissingProfile } from "./profile-missing-boundary";
import { ProfileHeaderContent, ProfileHeaderContentSkeleton } from "./profile-header";

/** The profile `bridge.get_profile` gives, read by the reader's browser from public Hive API nodes (docs/HAFSQL_NOTES.md §20). */
export function useBrowserProfile(account: string): ChainRead<UserProfile> & { retry: () => void } {
  return useChainRead(account, async () => {
    const { readProfile } = await import("@/client-chain/reads");
    return readProfile(account);
  });
}

/**
 * A profile header read in the browser, shown by the one `ProfileHeaderContent` (the account's own
 * Hive Power is not read here). `setsTitle`: the tab title is the profile's, once read (the shell). An
 * account the nodes say does not exist is reported to the page's `ProfileMissingBoundary`.
 */
export function BrowserProfileHeaderView({ profile, setsTitle = false }: { profile: ChainRead<UserProfile> & { retry: () => void }; setsTitle?: boolean }) {
  const t = useTranslations("Profile");
  // No such account: the whole profile page becomes the one not-found notice (ProfileMissingBoundary).
  useReportMissingProfile(profile.status === "loading" ? null : profile.status === "missing");
  useDocumentTitle(setsTitle && profile.status === "found" ? t("metaName", { displayName: profile.value.displayName, name: profile.value.name }) : null);
  if (profile.status === "loading") return <ProfileHeaderContentSkeleton />;
  if (profile.status === "failed") return <ChainReadFailed retry={profile.retry} />;
  if (profile.status === "missing") return null;
  return <ProfileHeaderContent profile={profile.value} />;
}

/** The profile header of a server profile page whose chain reads the reader's browser makes (the layout, for anonymous readers). */
export function BrowserProfileHeader({ account }: { account: string }) {
  return <BrowserProfileHeaderView profile={useBrowserProfile(account)} />;
}
