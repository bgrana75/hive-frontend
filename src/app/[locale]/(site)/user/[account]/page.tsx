import { getTranslations } from "next-intl/server";

import { PostFeed } from "@/components/post/post-feed";
import { PostFeedSkeleton } from "@/components/post/post-feed-skeleton";
import { profileAccount, profileMetadata, ProfileTabFrame, viewerIs } from "@/components/user/profile-page";
import { getAuthorPosts } from "@/domain/post/post.data";

type Props = PageProps<"/[locale]/user/[account]">;

export const generateMetadata = ({ params }: Props) => profileMetadata(params, "posts");

/** A profile's Posts tab (`/@account`): the account's root posts, newest first, in the normal cards. */
export default async function ProfilePostsPage({ params }: Props) {
  const t = await getTranslations("Feed");
  return (
    <ProfileTabFrame error={{ title: t("error.title"), description: t("error.description") }} fallback={<PostFeedSkeleton />}>
      <Posts params={params} />
    </ProfileTabFrame>
  );
}

async function Posts({ params }: Pick<Props, "params">) {
  const account = await profileAccount(params, "posts");
  const page = await getAuthorPosts(account, null, await viewerIs(account));
  return <PostFeed sort="new" scope={{ kind: "author", name: account }} initialPage={page} />;
}
