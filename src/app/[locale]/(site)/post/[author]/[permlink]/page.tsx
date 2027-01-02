import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { BrowserCommentThread } from "@/components/comment/browser-comment-thread";
import { CommentThreadView } from "@/components/comment/comment-thread-view";

import { CommunityAboutCard } from "@/components/community/community-about-card";
import { BrowserPermalink } from "@/components/post/browser-permalink";
import { PermalinkView, type PermalinkThread } from "@/components/post/permalink-view";
import { BrowserAuthorCard } from "@/components/user/browser-author-card";
import { PostPageSkeleton } from "@/components/post/post-page-skeleton";

import { JsonLd } from "@/components/seo/json-ld";
import { seoAlternates } from "@/components/seo/seo-metadata";
import { DegradedNotice } from "@/components/shell/degraded-notice";

import { PageLayout } from "@/components/shell/page-layout";
import { UnavailableState } from "@/components/shell/unavailable-state";

import { SnapsAbout } from "@/components/snap/snaps-about";

import { EmptyState } from "@/components/ui/empty";
import { ErrorBoundary } from "@/components/ui/error-state";
import { AuthorCard } from "@/components/user/author-card";
import { MoreVideos } from "@/components/video/more-videos";
import { routes } from "@/config/routes";
import { parseCommentSort } from "@/domain/comment/comment";
import { getComments } from "@/domain/comment/comment.data";
import { getCommunity } from "@/domain/community/community.data";

import { postLayoutOf, type PostDetail as PostDetailDto } from "@/domain/post/post";
import type { Permalink } from "@/domain/post/permalink";
import { getMirroredPermalink, getPermalink } from "@/domain/post/permalink.data";
import { postJsonLd } from "@/domain/seo/json-ld";
import type { SnapPage } from "@/domain/snap/snap";

import { readsChainInBrowser } from "@/domain/source/source.data";

type Props = PageProps<"/[locale]/post/[author]/[permlink]">;

/**
 * A post and its comments: `/@author/permlink` (rewritten here). The same page serves a comment's
 * permalink: it shows the root post with that comment's thread. A snap's permalink (and a reply's
 * in a snap's thread) shows the snap view instead: the snap and its replies (`PermalinkView`).
 * The frame paints at once; the post streams in (mirror, else HafSQL), and the comments stream
 * after it from HafSQL (read in parallel with the post), so a slow or failed thread never holds
 * back or breaks the post. For an anonymous reader the server reads only the mirror and the
 * reader's browser reads the rest (`shownPermalink`, docs/HAFSQL_NOTES.md §20).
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

/** What this request shows: the server's reads, or (the reader's browser reads the chain) the mirror's, else the browser view. */
type Shown = { source: "server" | "mirror"; permalink: Permalink } | { source: "browser" };

/**
 * The permalink this request shows, or null (not found). A page whose chain reads the reader's
 * browser makes (`readsChainInBrowser`, docs/HAFSQL_NOTES.md §20) reads only our mirror: what it
 * does not hold is the browser view, never "could not load". `unavailable`: the server's chain reads
 * were refused now (signed-in readers and search engines only).
 */
async function shownPermalink(params: Props["params"]): Promise<Shown | "unavailable" | null> {
  const { author, permlink } = await params;
  if (await readsChainInBrowser()) {
    const found = await getMirroredPermalink(author, permlink);
    if (found === "deleted") return null;
    return found ? { source: "mirror", permalink: found } : { source: "browser" };
  }
  const found = await getPermalink(author, permlink);
  return found === null || found === "unavailable" ? found : { source: "server", permalink: found };
}

async function PostView({ params, searchParams }: Props) {
  const { author, permlink } = await params;
  const sort = parseCommentSort((await searchParams).sort);
  // The thread hangs under the URL's own key whatever the URL turns out to be (a post, a reply in
  // focus, a snap), so the server reads it alongside the post rather than after it: a post outside
  // the mirror then costs one HafSQL round trip before its comments, not two. `FirstComments` gets
  // the same cached read.
  if (!(await readsChainInBrowser())) void getComments(author, permlink, sort).catch(() => null);
  const shown = await shownPermalink(params);
  if (shown === null) notFound();
  if (shown === "unavailable") return <UnavailableState messages="Post" />;
  if (shown.source === "browser") return <BrowserPermalink target={{ author, permlink, sort }} />;
  return (
    <PermalinkView
      permalink={shown.permalink}
      sort={sort}
      structuredData={(post) => <JsonLd data={postJsonLd(post)} />}
      more={(post) => <MoreVideosBox post={post} />}
      thread={(thread) => (shown.source === "mirror" ? <BrowserCommentThread {...thread} /> : <FirstComments {...thread} />)}
    />
  );
}

/** The first page of the thread under `anchor`, read on the server. */
async function FirstComments({ anchor, sort, focus }: PermalinkThread) {
  const page = await getComments(anchor.author, anchor.permlink, sort);
  if (!page) {
    const t = await getTranslations("Comments");
    return <EmptyState title={t("empty.title")} description={t("empty.description")} />;
  }
  return (
    <>
      {page.degraded ? <DegradedNotice area="comments" /> : null}
      <CommentThreadView key={sort} anchor={{ author: anchor.author, permlink: anchor.permlink }} sort={sort} initialPage={page} focus={focus} />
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
  // When the post itself fails, the main column says so; the sidebar just stays empty (and so it
  // does for the browser view, which has no sidebar).
  const shown = await shownPermalink(params).catch(() => null);
  if (!shown || shown === "unavailable" || shown.source === "browser") return null;
  const found = shown.permalink;
  const Author = shown.source === "mirror" ? BrowserAuthorCard : AuthorCard;
  if (found.kind === "snap") {
    return (
      <>
        <Author user={found.page.snap.author} title={t("author")} />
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
      <Author user={page.post.author} title={t("author")} />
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
  let shown: Shown | null | "unavailable";
  try {
    shown = await shownPermalink(params);
  } catch {
    const t = await getTranslations("Post");
    return { title: t("error.title") };
  }
  if (shown === "unavailable") {
    const t = await getTranslations("Post");
    return { title: t("error.title") };
  }
  if (!shown) {
    const t = await getTranslations("NotBuilt");
    return { title: t("postNotFound.title") };
  }
  // The browser view: its content is not in the HTML, so it is not indexed (the view sets the title).
  if (shown.source === "browser") {
    const { author, permlink } = await params;
    return { title: (await getTranslations("ChainRead"))("shellTitle"), robots: { index: false }, alternates: await seoAlternates(routes.post(author, permlink), "content") };
  }
  const found = shown.permalink;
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
