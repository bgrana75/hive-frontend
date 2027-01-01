import { getTranslations } from "next-intl/server";

import { CommunityRows } from "@/components/community/community-row";
import { CommunityRowsSkeleton } from "@/components/community/community-skeletons";
import { Card, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty";
import { profileAccount, profileMetadata, ProfileTabFrame } from "@/components/user/profile-page";
import { DegradedNotice } from "@/components/shell/degraded-notice";
import { getAccountCommunities } from "@/domain/community/community.data";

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
  const [t, communities] = await Promise.all([getTranslations("Profile"), getAccountCommunities(account)]);
  if (communities === null) return <DegradedNotice area="subscriptions" degraded="refused" />;
  if (communities.length === 0) {
    return (
      <div className="px-3 sm:px-0">
        <EmptyState title={t("communities.empty.title")} description={t("communities.empty.description", { name: account })} />
      </div>
    );
  }
  return (
    <Card flushOnPhone>
      <CardTitle>{t("communities.title", { count: communities.length })}</CardTitle>
      <CommunityRows communities={communities} label={t("communities.label", { name: account })} />
    </Card>
  );
}
