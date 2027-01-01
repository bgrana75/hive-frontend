import { getTranslations } from "next-intl/server";

import { SnapTimeline } from "@/components/snap/snap-timeline";
import { DegradedNotice } from "@/components/shell/degraded-notice";
import { FeedSkeleton } from "@/components/post/post-feed-skeleton";
import { profileAccount, profileMetadata, ProfileTabFrame, viewerIs } from "@/components/user/profile-page";
import { getAuthorSnaps } from "@/domain/snap/snap.data";
import { readsChainInBrowser } from "@/domain/source/source.data";

type Props = PageProps<"/[locale]/user/[account]/snaps">;

export const generateMetadata = ({ params }: Props) => profileMetadata(params, "snaps");

/** A profile's Snaps tab: the account's snaps from every microblog app, newest first, in the normal cards. */
export default async function ProfileSnapsPage({ params }: Props) {
  const t = await getTranslations("Snaps");
  return (
    <ProfileTabFrame error={{ title: t("error.title"), description: t("error.description") }} fallback={<FeedSkeleton layout="snaps" />}>
      <Snaps params={params} />
    </ProfileTabFrame>
  );
}

async function Snaps({ params }: Pick<Props, "params">) {
  const account = await profileAccount(params, "snaps");
  // An anonymous reader's page makes no chain read: the mirror's snaps, and Load more goes on past them.
  const page = await getAuthorSnaps(account, null, await viewerIs(account), { fillFirstPage: !(await readsChainInBrowser()) });
  return (
    <>
      {page.degraded ? <DegradedNotice area="archive" /> : null}
      <SnapTimeline author={account} initialPage={page} />
    </>
  );
}
