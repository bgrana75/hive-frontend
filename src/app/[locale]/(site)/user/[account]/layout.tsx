import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { JsonLd } from "@/components/seo/json-ld";
import { PageLayout } from "@/components/shell/page-layout";
import { UnavailableState } from "@/components/shell/unavailable-state";
import { ErrorBoundary } from "@/components/ui/error-state";
import { ProfileCard, ProfileHeaderContent, ProfileHeaderContentSkeleton } from "@/components/user/profile-header";
import { BrowserProfileHeader } from "@/components/user/browser-profile-header";
import { ProfileMissingBoundary } from "@/components/user/profile-missing-boundary";
import { ProfileTabs, ProfileTabsSkeleton } from "@/components/user/profile-tabs";
import { isAccountName } from "@/domain/content/hive-identifiers";
import { profileJsonLd } from "@/domain/seo/json-ld";
import { readsChainInBrowser } from "@/domain/source/source.data";
import { getUserProfile, isProfileUnavailable } from "@/domain/user/user.data";

type Props = LayoutProps<"/[locale]/user/[account]">;

/**
 * Every profile page (`/@account`, its tabs, its followers and following lists, and the wallet):
 * the profile's card (the header, with the tab bar as its bottom row), then the section. The card
 * paints at once; the header and the tab bar stream into it, each on its own. An unknown account is a 404 (`../not-found.tsx`); when the profile cannot be
 * read the header says so and the section still shows. A name in another case shows nothing here:
 * its page redirects to the lower-case address.
 */
export default async function ProfileLayout({ params, children }: Props) {
  const t = await getTranslations("Profile");
  return (
    <PageLayout>
      <ProfileMissingBoundary>
      <ProfileCard
        tabs={
          <Suspense fallback={<ProfileTabsSkeleton />}>
            <Tabs params={params} />
          </Suspense>
        }
      >
        {/* A failed read shows its notice inside the card, inset from the card's edges. */}
        <div className="contents [&>[role=alert]]:m-3 sm:[&>[role=alert]]:m-4">
          <ErrorBoundary title={t("error.title")} description={t("error.description")}>
            <Suspense fallback={<ProfileHeaderContentSkeleton />}>
              <Header params={params} />
            </Suspense>
          </ErrorBoundary>
        </div>
      </ProfileCard>
      {children}
      </ProfileMissingBoundary>
    </PageLayout>
  );
}

async function accountOf(params: Props["params"]): Promise<string | null> {
  const name = decodeURIComponent((await params).account);
  return name === name.toLowerCase() ? name : null;
}

async function Header({ params }: Pick<Props, "params">) {
  const account = await accountOf(params);
  if (account === null) return null;
  if (!isAccountName(account)) notFound();
  // An anonymous reader's browser reads the header (docs/HAFSQL_NOTES.md §20): never "could not load" here.
  if (await readsChainInBrowser()) return <BrowserProfileHeader account={account} />;
  const profile = await getUserProfile(account).catch((error: unknown) => {
    // No source can read it now (HafSQL kept for signed-in readers or down, the Hive API refusing):
    // the header's error state, without a render error for an expected failure.
    if (isProfileUnavailable(error)) return undefined;
    throw error;
  });
  if (profile === undefined) return <UnavailableState messages="Profile" />;
  if (!profile) notFound();
  // Structured data from the header's own read (docs/SEO.md): every section is the account's profile page.
  return (
    <>
      <JsonLd data={profileJsonLd(profile)} />
      <ProfileHeaderContent profile={profile} />
    </>
  );
}

async function Tabs({ params }: Pick<Props, "params">) {
  const account = await accountOf(params);
  return account === null ? null : <ProfileTabs account={account} />;
}
