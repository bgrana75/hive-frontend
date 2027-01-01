import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense, type ReactNode } from "react";

import { seoAlternates } from "@/components/seo/seo-metadata";
import { ErrorBoundary } from "@/components/ui/error-state";
import { routes } from "@/config/routes";
import { isAccountName } from "@/domain/content/hive-identifiers";
import { isIndexedProfileSection } from "@/domain/seo/indexing";
import { getSession } from "@/domain/session/session.data";
import { readsChainInBrowser } from "@/domain/source/source.data";
import type { ProfileList, ProfileTab } from "@/domain/user/profile-tabs";
import { getUserProfile } from "@/domain/user/user.data";

/**
 * What every profile page shares (`/@account` and its tabs and lists, under
 * `src/app/[locale]/(site)/user/[account]`): the account from the URL, the metadata, the viewer check, and
 * the frame a tab streams into. The header and tab bar are the layout's.
 */

type AccountParams = Promise<{ account: string }>;
type ProfileSection = ProfileTab | ProfileList;

const sectionUrl = (account: string, section: ProfileSection) =>
  section === "followers" || section === "following" ? routes.userList(account, section) : routes.userTab(account, section);

/**
 * The account a profile page is for: a name in another case moves to the lower-case address of the
 * same section (Hive names are lower case); something that cannot be a Hive name is a 404.
 */
export async function profileAccount(params: AccountParams, section: ProfileSection): Promise<string> {
  const { account } = await params;
  const name = decodeURIComponent(account);
  const lower = name.toLowerCase();
  if (lower !== name) permanentRedirect(sectionUrl(lower, section));
  if (!isAccountName(name)) notFound();
  return name;
}

/** Whether the logged-in viewer is `account` (it also sees its own posts that are hidden from others). Per request. */
export async function viewerIs(account: string): Promise<boolean> {
  return (await getSession())?.account === account;
}

/**
 * A profile section's title, description (the profile's about line), canonical URL and social
 * card (the avatar). An unknown account gets the not-found title; a failed read a generic one.
 * User content: one canonical, the unprefixed URL (`?view=blog` included, docs/SEO.md); only the
 * sections `isIndexedProfileSection` names may be indexed.
 */
export async function profileMetadata(params: AccountParams, section: ProfileSection): Promise<Metadata> {
  const { account } = await params;
  const name = decodeURIComponent(account).toLowerCase();
  const t = await getTranslations("Profile");
  // An anonymous reader's browser reads the profile (docs/HAFSQL_NOTES.md §20): the name alone here.
  const browser = isAccountName(name) && (await readsChainInBrowser());
  const profile = !isAccountName(name) ? null : browser ? { name, displayName: name, about: null, avatarUrl: null } : await getUserProfile(name).catch(() => undefined);
  if (profile === undefined) return { title: t("error.title") };
  if (!profile) {
    const n = await getTranslations("NotBuilt");
    return { title: n("userNotFound.title") };
  }
  const who = t("metaName", { displayName: profile.displayName, name: profile.name });
  const title = section === "posts" ? who : t("metaSection", { who, section: t(`sections.${section}`) });
  const description = profile.about ?? t("metaDescription", { name: profile.name });
  const url = sectionUrl(profile.name, section);
  const images = profile.avatarUrl ? [profile.avatarUrl] : undefined;
  return {
    title,
    description,
    alternates: await seoAlternates(url, "content"),
    robots: isIndexedProfileSection(section) ? undefined : { index: false },
    openGraph: { type: "profile", url, title, description, username: profile.name, images },
    twitter: { card: "summary", title, description },
  };
}

/**
 * The frame one profile tab streams into: its skeleton while loading, and its own error notice when
 * the read fails, so a failing tab never takes the header or the other tabs with it.
 */
export function ProfileTabFrame({ error, fallback, children }: { error: { title: string; description: string }; fallback: ReactNode; children: ReactNode }) {
  return (
    <ErrorBoundary title={error.title} description={error.description}>
      <Suspense fallback={fallback}>{children}</Suspense>
    </ErrorBoundary>
  );
}
