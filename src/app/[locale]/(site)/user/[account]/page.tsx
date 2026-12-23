import { getTranslations } from "next-intl/server";

import { PostFeed } from "@/components/post/post-feed";
import { PostFeedSkeleton } from "@/components/post/post-feed-skeleton";
import { profileAccount, profileMetadata, ProfileTabFrame, viewerIs } from "@/components/user/profile-page";
import { ProfileBlogPosts, ProfilePostViewTabs } from "@/components/user/profile-post-views";
import { getAuthorBlog, getAuthorPosts } from "@/domain/post/post.data";
import { parseProfilePostView } from "@/domain/user/profile-tabs";

type Props = PageProps<"/[locale]/user/[account]">;

export const generateMetadata = ({ params }: Props) => profileMetadata(params, "posts");

/**
 * A profile's Posts tab (`/@account`): the account's root posts, newest first, in the normal cards;
 * or, with `?view=blog`, its blog: posts and reblogs.
 */
export default async function ProfilePostsPage({ params, searchParams }: Props) {
  const t = await getTranslations("Feed");
  return (
    <ProfileTabFrame error={{ title: t("error.title"), description: t("error.description") }} fallback={<PostFeedSkeleton />}>
      <Posts params={params} searchParams={searchParams} />
    </ProfileTabFrame>
  );
}

async function Posts({ params, searchParams }: Pick<Props, "params" | "searchParams">) {
  const account = await profileAccount(params, "posts");
  const view = parseProfilePostView((await searchParams).view);
  return (
    <div className="flex flex-col gap-2 sm:gap-3.5">
      <div className="px-3 sm:px-0">
        <ProfilePostViewTabs account={account} view={view} />
      </div>
      {view === "blog" ? (
        <ProfileBlogPosts account={account} initialPage={await getAuthorBlog(account, null)} />
      ) : (
        <PostFeed sort="new" scope={{ kind: "author", name: account }} initialPage={await getAuthorPosts(account, null, await viewerIs(account))} />
      )}
    </div>
  );
}
