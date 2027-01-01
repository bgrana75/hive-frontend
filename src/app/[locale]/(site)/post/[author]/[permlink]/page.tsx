import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { RootCommentComposer } from "@/components/comment/comment-composer";
import { CommentHeading } from "@/components/comment/comment-heading";
import { CommentThreadProvider } from "@/components/comment/comment-thread-context";
import { CommentThreadSkeleton } from "@/components/comment/comment-thread-skeleton";
import { CommentThreadView } from "@/components/comment/comment-thread-view";
import { CommentSortTabs } from "@/components/comment/comment-sort-tabs";
import { CommunityAboutCard } from "@/components/community/community-about-card";
import { COMMENTS_ID, PostDetail } from "@/components/post/post-detail";
import { PostPageSkeleton } from "@/components/post/post-page-skeleton";
import { PendingPostSwitch } from "@/components/post/pending-post";
import { PostPageHeader } from "@/components/post/post-page-header";
import { PostWatch } from "@/components/post/post-watch";
import { JsonLd } from "@/components/seo/json-ld";
import { seoAlternates } from "@/components/seo/seo-metadata";
import { DegradedNotice } from "@/components/shell/degraded-notice";
import { NavSection } from "@/components/shell/nav-location";
import { PageLayout } from "@/components/shell/page-layout";
import { UnavailableState } from "@/components/shell/unavailable-state";
import { SnapDetail } from "@/components/snap/snap-detail";
import { SnapPageHeader } from "@/components/snap/snap-page-header";
import { SnapsAbout } from "@/components/snap/snaps-about";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty";
import { ErrorBoundary } from "@/components/ui/error-state";
import { AuthorCard } from "@/components/user/author-card";
import { MoreVideos } from "@/components/video/more-videos";
import { routes } from "@/config/routes";
import { parseCommentSort, type CommentSort } from "@/domain/comment/comment";
import { getComments } from "@/domain/comment/comment.data";
import { getCommunity } from "@/domain/community/community.data";
import { contentKey } from "@/domain/content/content";
import { postLayoutOf, type PostDetail as PostDetailDto, type PostPage as PostPageDto } from "@/domain/post/post";
import { getPostPage } from "@/domain/post/post.data";
import { postJsonLd } from "@/domain/seo/json-ld";
import type { SnapPage } from "@/domain/snap/snap";
import { getSnapPage } from "@/domain/snap/snap.data";
import { isExpectedRefusal } from "@/domain/source/source.data";

type Props = PageProps<"/[locale]/post/[author]/[permlink]">;

/**
 * A post and its comments: `/@author/permlink` (rewritten here). The same page serves a comment's
 * permalink: it shows the root post with that comment's thread. A snap's permalink (and a reply's
 * in a snap's thread) shows the snap view instead: the snap and its replies (`loadPermalink`).
 * The frame paints at once; the post streams in (mirror, else HafSQL), and the comments stream
 * after it from HafSQL (read in parallel with the post), so a slow or failed thread never holds
 * back or breaks the post.
 */
export default async function PostPage({ params, searchParams }: Props) {
  const t = await getTranslations("Post");
  return (
    <PageLayout aside={<PostSidebar params={params} />}>
      <ErrorBoundary title={t("error.title")} description={t("error.description")}>
        <Suspense fallback={<PostPageSkeleton />}>
          <PostView params={params} searchParams={searchParams} />
        </Suspense>
      </ErrorBoundary>
    </PageLayout>
  );
}

type Permalink = { kind: "post"; page: PostPageDto } | { kind: "snap"; page: SnapPage };

/**
 * What a Hive permalink is: a post (or a reply in a post's thread), else a snap (or a reply in a
 * snap's thread), else null. The post DAL hands snap threads over (it returns null for them), so a
 * post costs one lookup and only a URL that is not a post tries the snap DAL.
 */
async function permalinkOf(author: string, permlink: string): Promise<Permalink | null | "unavailable"> {
  try {
    const post = await getPostPage(author, permlink);
    if (post) return { kind: "post", page: post };
    const snap = await getSnapPage(author, permlink);
    return snap ? { kind: "snap", page: snap } : null;
  } catch (error) {
    // The chain reads were refused now (an expected refusal): the page's error state, not thrown.
    if (isExpectedRefusal(error)) return "unavailable";
    throw error;
  }
}

async function loadPermalink(params: Props["params"]): Promise<Permalink | "unavailable"> {
  const { author, permlink } = await params;
  const found = await permalinkOf(author, permlink);
  if (!found) notFound();
  return found;
}

async function PostView({ params, searchParams }: Props) {
  // The thread hangs under the URL's own key whatever the URL turns out to be (a post, a reply in
  // focus, a snap), so it is read alongside the post rather than after it: a post outside the
  // mirror then costs one HafSQL round trip before its comments, not two. `FirstComments` gets
  // the same cached read.
  const { author, permlink } = await params;
  void getComments(author, permlink, parseCommentSort((await searchParams).sort)).catch(() => null);
  const found = await loadPermalink(params);
  if (found === "unavailable") return <UnavailableState messages="Post" />;
  if (found.kind === "snap") {
    const { snap, focus } = found.page;
    const root = { author: snap.author.name, permlink: snap.permlink };
    return (
      <>
        <NavSection section="snaps" />
        <SnapPageHeader rootUrl={focus ? snap.url : null} />
        <SnapDetail snap={snap} repliesId={COMMENTS_ID} />
        <CommentSection
          root={root}
          anchor={focus ?? root}
          total={snap.replyCount}
          focusKey={focus ? contentKey(focus.author, focus.permlink) : null}
          postUrl={snap.url}
          searchParams={searchParams}
        />
      </>
    );
  }
  const { post, focus } = found.page;
  return (
    <>
      {focus ? null : <JsonLd data={postJsonLd(post)} />}
      <PostPageHeader community={post.community} rootUrl={focus ? post.url : null} />
      <PendingPostSwitch state="found" url={post.url}>
        {post.video && postLayoutOf(post) === "watch" ? (
          <>
            <NavSection section="videos" />
            <PostWatch post={{ ...post, video: post.video }} more={<MoreVideosBox post={post} />} />
          </>
        ) : (
          <PostDetail post={post} />
        )}
      </PendingPostSwitch>
      <CommentSection
        root={{ author: post.author.name, permlink: post.permlink }}
        anchor={focus ?? { author: post.author.name, permlink: post.permlink }}
        total={post.replyCount}
        focusKey={focus ? contentKey(focus.author, focus.permlink) : null}
        postUrl={post.url}
        searchParams={searchParams}
      />
    </>
  );
}

/** The comment section under a post or a snap (`root`): composer, heading, sort, and the thread under `anchor`. */
async function CommentSection({
  root,
  anchor,
  total,
  focusKey,
  postUrl,
  searchParams,
}: {
  root: { author: string; permlink: string };
  anchor: { author: string; permlink: string };
  total: number;
  focusKey: string | null;
  postUrl: string;
  searchParams: Props["searchParams"];
}) {
  const t = await getTranslations("Comments");
  const sort = parseCommentSort((await searchParams).sort);
  return (
    <Card as="section" padding="lg" flushOnPhone id={COMMENTS_ID} aria-labelledby="comments-heading" className="scroll-mt-20">
      <CommentThreadProvider root={root}>
        <RootCommentComposer post={root} />
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
          <CommentHeading total={total} />
          <CommentSortTabs sort={sort} />
        </div>
        <ErrorBoundary title={t("error.title")} description={t("error.description")}>
          <Suspense key={sort} fallback={<CommentThreadSkeleton />}>
            <FirstComments anchor={anchor} sort={sort} focusKey={focusKey} postUrl={postUrl} />
          </Suspense>
        </ErrorBoundary>
      </CommentThreadProvider>
    </Card>
  );
}

async function FirstComments({
  anchor,
  sort,
  focusKey,
  postUrl,
}: {
  anchor: { author: string; permlink: string };
  sort: CommentSort;
  focusKey: string | null;
  postUrl: string;
}) {
  const page = await getComments(anchor.author, anchor.permlink, sort);
  if (!page) {
    const t = await getTranslations("Comments");
    return <EmptyState title={t("empty.title")} description={t("empty.description")} />;
  }
  return (
    <>
      {page.degraded ? <DegradedNotice area="comments" /> : null}
      <CommentThreadView
        key={sort}
        anchor={{ author: anchor.author, permlink: anchor.permlink }}
        sort={sort}
        initialPage={page}
        focus={focusKey ? { key: focusKey, postUrl } : null}
      />
    </>
  );
}

/** "More videos" for a watch page: its own boundary, so a failed or slow read never holds back the page. */
async function MoreVideosBox({ post }: { post: PostDetailDto }) {
  const t = await getTranslations("Videos.watch");
  return (
    <ErrorBoundary title={t("moreError")}>
      <Suspense fallback={null}>
        <MoreVideos post={post} reference={post.asOf} />
      </Suspense>
    </ErrorBoundary>
  );
}

async function PostSidebar({ params }: Pick<Props, "params">) {
  const t = await getTranslations("Sidebar");
  return (
    <ErrorBoundary title={t("communityError")}>
      <Suspense fallback={null}>
        <SidebarBoxes params={params} />
      </Suspense>
    </ErrorBoundary>
  );
}

async function SidebarBoxes({ params }: Pick<Props, "params">) {
  const t = await getTranslations("Sidebar");
  const { author, permlink } = await params;
  // When the post itself fails, the main column says so; the sidebar just stays empty.
  const found = await permalinkOf(author, permlink).catch(() => null);
  if (!found || found === "unavailable") return null;
  if (found.kind === "snap") {
    return (
      <>
        <AuthorCard user={found.page.snap.author} title={t("author")} />
        <SnapsAbout />
      </>
    );
  }
  const page = found.page;
  // A watch page's right column is "More videos" (the same list sits under the description below xl).
  if (postLayoutOf(page.post) === "watch") return <MoreVideosBox post={page.post} />;
  const community = page.post.community ? await getCommunity(page.post.community.name) : null;
  return (
    <>
      {community ? <CommunityAboutCard community={community} /> : null}
      <AuthorCard user={page.post.author} title={t("author")} />
    </>
  );
}

/**
 * Title, description, canonical URL and the share image (through the image proxy). A comment's
 * permalink is its own page: canonical to itself, titled after the post it belongs to. User content:
 * one canonical, the unprefixed URL, from every language form (docs/SEO.md). A post the public rules
 * hide (muted, grey, NSFW …) is never indexed.
 */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { author, permlink } = await params;
  let found: Permalink | null | "unavailable";
  try {
    found = await permalinkOf(author, permlink);
  } catch {
    const t = await getTranslations("Post");
    return { title: t("error.title") };
  }
  if (found === "unavailable") {
    const t = await getTranslations("Post");
    return { title: t("error.title") };
  }
  if (!found) {
    const t = await getTranslations("NotBuilt");
    return { title: t("postNotFound.title") };
  }
  if (found.kind === "snap") return snapMetadata(found.page);
  const { post, focus } = found.page;
  const url = focus ? routes.post(focus.author, focus.permlink) : post.url;
  const images = post.thumbnailUrl ? [post.thumbnailUrl] : undefined;
  const description = post.excerpt || (await getTranslations("Post"))("metaDescription", { name: post.author.name });
  return {
    title: post.title,
    description,
    alternates: await seoAlternates(url, "content"),
    robots: post.visibility.hidden ? { index: false } : undefined,
    openGraph: {
      type: "article",
      url,
      title: post.title,
      description,
      publishedTime: post.createdAt,
      authors: [post.author.profileUrl],
      images,
    },
    twitter: { card: images ? "summary_large_image" : "summary", title: post.title, images },
  };
}

/** A snap's title, description and canonical URL (a reply's permalink is canonical to itself). */
async function snapMetadata({ snap, focus }: SnapPage): Promise<Metadata> {
  const t = await getTranslations("Snaps");
  const title = t("detail.title", { name: snap.author.name });
  const url = focus ? routes.snap(focus.author, focus.permlink) : snap.url;
  const description = snap.excerpt || t("detail.metaDescription", { name: snap.author.name });
  return {
    title,
    description,
    alternates: await seoAlternates(url, "content"),
    robots: snap.visibility.hidden ? { index: false } : undefined,
    openGraph: { type: "article", url, title, description, publishedTime: snap.createdAt, authors: [snap.author.profileUrl] },
    twitter: { card: "summary", title },
  };
}
