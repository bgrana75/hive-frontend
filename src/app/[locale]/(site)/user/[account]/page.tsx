import { getTranslations } from "next-intl/server";

import { PostFeed } from "@/components/post/post-feed";
import { PostFeedSkeleton } from "@/components/post/post-feed-skeleton";
import { QueryBoundary } from "@/components/shell/query-boundary";
import { ErrorBoundary } from "@/components/ui/error-state";
import { profileAccount, profileMetadata, ProfileTabFrame, viewerIs } from "@/components/user/profile-page";
import { ProfileBlogPosts, ProfilePostViewTabs, ProfileTabControls } from "@/components/user/profile-post-views";
import { getAuthorBlog, getAuthorPosts } from "@/domain/post/post.data";
import type { PostFeedPage } from "@/domain/post/post";
import { DegradedNotice } from "@/components/shell/degraded-notice";
import { readsChainInBrowser } from "@/domain/source/source.data";
import { parseProfilePostView } from "@/domain/user/profile-tabs";

type Props = PageProps<"/[locale]/user/[account]">;

export const generateMetadata = ({ params }: Props) => profileMetadata(params, "posts");

/** The query parameter that chooses the Posts tab's list. */
const VIEW_QUERY = ["view"] as const;

/**
 * A profile's Posts tab (`/@account`): the account's root posts, newest first, in the normal cards;
 * or, with `?view=blog`, its blog: posts and reblogs. The view choice sits above the list, which
 * starts over (its skeleton) the moment the view changes.
 */
export default async function ProfilePostsPage({ params, searchParams }: Props) {
  const t = await getTranslations("Feed");
  return (
    <ProfileTabFrame error={{ title: t("error.title"), description: t("error.description") }} fallback={<PostFeedSkeleton />}>
      <Posts params={params} searchParams={searchParams} />
    </ProfileTabFrame>
  );
}

/** The view choice stays when the list fails: the list has its own error notice. */
async function Posts({ params, searchParams }: Pick<Props, "params" | "searchParams">) {
  const [account, t] = await Promise.all([profileAccount(params, "posts"), getTranslations("Feed")]);
  return (
    <div className="flex flex-col gap-2 sm:gap-3">
      <ProfileTabControls>
        <ProfilePostViewTabs account={account} />
      </ProfileTabControls>
      <QueryBoundary params={VIEW_QUERY} fallback={<PostFeedSkeleton />}>
        <ErrorBoundary title={t("error.title")} description={t("error.description")}>
          <PostList account={account} searchParams={searchParams} />
        </ErrorBoundary>
      </QueryBoundary>
    </div>
  );
}

async function PostList({ account, searchParams }: { account: string; searchParams: Props["searchParams"] }) {
  const view = parseProfilePostView((await searchParams).view);
  return view === "blog" ? (
    <ProfileBlogPosts account={account} initialPage={await getAuthorBlog(account, null)} />
  ) : (
    <AuthorPosts account={account} page={await getAuthorPosts(account, null, await viewerIs(account), { fillFirstPage: !(await readsChainInBrowser()) })} />
  );
}

function AuthorPosts({ account, page }: { account: string; page: PostFeedPage }) {
  return (
    <>
      {page.degraded ? <DegradedNotice area="archive" /> : null}
      <PostFeed sort="new" scope={{ kind: "author", name: account }} initialPage={page} />
    </>
  );
}
