import { getTranslations } from "next-intl/server";

import { AccountCommunities } from "@/components/community/account-communities";
import { BrowserAccountCommunities } from "@/components/community/browser-account-communities";
import { CommunityRowsSkeleton } from "@/components/community/community-skeletons";
import { profileAccount, profileMetadata, ProfileTabFrame } from "@/components/user/profile-page";
import { DegradedNotice } from "@/components/shell/degraded-notice";
import { getAccountCommunities } from "@/domain/community/community.data";
import { readsChainInBrowser } from "@/domain/source/source.data";

type Props = PageProps<"/[locale]/user/[account]/communities">;

export const generateMetadata = ({ params }: Props) => profileMetadata(params, "communities");

/** A profile's Communities tab: the communities the account subscribes to, newest first, with its role in each. */
export default async function ProfileCommunitiesPage({ params }: Props) {
  const t = await getTranslations("Profile");
  return (
    <ProfileTabFrame
      error={{ title: t("communities.error.title"), description: t("communities.error.description") }}
      fallback={<CommunityRowsSkeleton />}
    >
      <Communities params={params} />
    </ProfileTabFrame>
  );
}

async function Communities({ params }: Pick<Props, "params">) {
  const account = await profileAccount(params, "communities");
  // An anonymous reader's browser reads the subscriptions (docs/HAFSQL_NOTES.md §20).
  if (await readsChainInBrowser()) return <BrowserAccountCommunities account={account} />;
  const communities = await getAccountCommunities(account);
  if (communities === null) return <DegradedNotice area="subscriptions" degraded="refused" />;
  return <AccountCommunities account={account} communities={communities} />;
}
