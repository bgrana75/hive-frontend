import { getTranslations } from "next-intl/server";

import { LikedFeed } from "@/components/like/liked-feed";
import { PostFeedSkeleton } from "@/components/post/post-feed-skeleton";
import { DegradedNotice } from "@/components/shell/degraded-notice";
import { profileAccount, profileMetadata, ProfileTabFrame, viewerIs } from "@/components/user/profile-page";
import { getLikedContent } from "@/domain/like/liked.data";

type Props = PageProps<"/[locale]/user/[account]/likes">;

export const generateMetadata = ({ params }: Props) => profileMetadata(params, "likes");

/** A profile's Likes tab: the posts and snaps the account liked (likes are public on chain), newest like first. */
export default async function ProfileLikesPage({ params }: Props) {
  const t = await getTranslations("Profile");
  return (
    <ProfileTabFrame error={{ title: t("likes.error.title"), description: t("likes.error.description") }} fallback={<PostFeedSkeleton />}>
      <Likes params={params} />
    </ProfileTabFrame>
  );
}

async function Likes({ params }: Pick<Props, "params">) {
  const account = await profileAccount(params, "likes");
  const page = await getLikedContent(account, null, await viewerIs(account));
  return (
    <>
      {page.degraded ? <DegradedNotice area="archive" degraded={page.degraded} /> : null}
      <LikedFeed account={account} initialPage={page} />
    </>
  );
}
