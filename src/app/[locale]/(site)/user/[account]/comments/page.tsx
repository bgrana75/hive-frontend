import { getTranslations } from "next-intl/server";

import { AuthorCommentFeed } from "@/components/comment/author-comment-feed";
import { PostFeedSkeleton } from "@/components/post/post-feed-skeleton";
import { profileAccount, profileMetadata, ProfileTabFrame } from "@/components/user/profile-page";
import { getAuthorComments } from "@/domain/comment/author-comments.data";

type Props = PageProps<"/[locale]/user/[account]/comments">;

export const generateMetadata = ({ params }: Props) => profileMetadata(params, "comments");

/** A profile's Comments tab: the account's replies (not its snaps), newest first, each with the post it answers. */
export default async function ProfileCommentsPage({ params }: Props) {
  const t = await getTranslations("Profile");
  return (
    <ProfileTabFrame error={{ title: t("comments.error.title"), description: t("comments.error.description") }} fallback={<PostFeedSkeleton />}>
      <Comments params={params} />
    </ProfileTabFrame>
  );
}

async function Comments({ params }: Pick<Props, "params">) {
  const account = await profileAccount(params, "comments");
  return <AuthorCommentFeed author={account} initialPage={await getAuthorComments(account, null)} />;
}
