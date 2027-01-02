import { getTranslations } from "next-intl/server";

import { SignInToSee } from "@/components/auth/sign-in-to-see";

import { AuthorCommentFeed } from "@/components/comment/author-comment-feed";
import { PostFeedSkeleton } from "@/components/post/post-feed-skeleton";
import { profileAccount, profileMetadata, ProfileTabFrame } from "@/components/user/profile-page";
import { readsChainInBrowser } from "@/domain/source/source.data";
import { getAuthorComments } from "@/domain/comment/author-comments.data";
import { DegradedNotice } from "@/components/shell/degraded-notice";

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
  // Replies are read from HafSQL only; an anonymous reader's page makes no chain read (docs/HAFSQL_NOTES.md §20).
  if (await readsChainInBrowser()) return <SignInToSee />;
  const page = await getAuthorComments(account, null);
  return (
    <>
      {page.degraded ? <DegradedNotice area="archive" /> : null}
      <AuthorCommentFeed author={account} initialPage={page} />
    </>
  );
}
