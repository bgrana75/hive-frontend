"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";

import { CardVideo } from "@/components/content/card-video";
import { ContentImage } from "@/components/content/content-image";
import { ImageCarousel } from "@/components/content/image-carousel";
import { PictureLink } from "@/components/content/picture-link";
import { DoubleTapLike } from "@/components/like/double-tap-like";
import { useGalleryReport } from "@/components/reading/gallery-report";
import { ImpressionMarker } from "@/components/reading/impression-marker";
import { useNavigate } from "@/components/shell/use-navigate";
import { Card } from "@/components/ui/card";
import type { PostSummary } from "@/domain/post/post";

import { PostActions } from "./post-actions";
import { notePostOpening } from "./post-layout-hint";
import { PostMeta } from "./post-meta";

export type PostCardProps = {
  post: PostSummary;
  /** ISO "now" the page was computed at (PostFeedPage.asOf): the server's reference for time labels. */
  reference: string;
  /** Load the image at once (the first cards, above the fold). */
  eagerImage?: boolean;
  /** Leave the community out of the meta line (the community's own feed). */
  hideCommunity?: boolean;
  /** Leave the author out of the meta line (their own profile). */
  hideAuthor?: boolean;
  /** Pinned by the community's moderators (shown above a community's Hot feed). */
  pinned?: boolean;
};

/** Phones show the image OR a three-line excerpt (approved); from `sm` up, two lines and the image. */
const EXCERPT_CLASS: Record<PostSummary["mobileMedia"], string> = {
  image: "max-sm:hidden",
  excerpt: "line-clamp-3",
  none: "",
};

/**
 * A post in a feed (docs/UI_DESIGN.md, Reddit-style card): the community (or the author, for a post in
 * none), then age; title; excerpt; image, or the video the post leads with, playable in place
 * (CardVideo); a post with several pictures shows them all, one at a time (ImageCarousel; how far a
 * logged-in reader browses them is a reading signal, `useGalleryReport`); the shared action row (PostActions). For a logged-in reader it reports one impression
 * when it has been on screen (ImpressionMarker; reading signals, docs/RECOMMENDER.md §12).
 *
 * Two views from the same HTML (the reader's choice, `post-view.ts`): the card, and the compact row
 * (`compact:` styles): meta and a smaller title with a small thumbnail on the right, then the action row;
 * no excerpt, no large picture. The DOM is the same in both, so the remembered list, the impression
 * marker and the card's place on going back work alike.
 */
export function PostCard({ post, reference, eagerImage = false, hideCommunity = false, hideAuthor = false, pinned = false }: PostCardProps) {
  const t = useTranslations("Post");
  const titleId = `post-${post.id}`;
  const imageAlt = t("imageAlt", { title: post.title });
  // The post page's skeleton takes the shape of the page this card opens (a watch page for a video).
  const opening = () => notePostOpening(post.video !== null);
  const { navigate } = useNavigate();
  // A finger's or a pen's single tap on the picture, once the double-tap window passed: the title's own navigation.
  const openFromPicture = () => {
    opening();
    navigate(post.url);
  };

  return (
    <Card as="article" flushOnPhone compactable aria-labelledby={titleId} data-slot="post-card" pressable>
      <ImpressionMarker author={post.author.name} permlink={post.permlink} id={post.id} />
      <div className="flex flex-col gap-2.5 compact:gap-1.5">
        <div className="flex gap-3">
          <div className="flex min-w-0 flex-1 flex-col gap-2.5 compact:gap-1.5">
            <PostMeta post={post} reference={reference} hideCommunity={hideCommunity} hideAuthor={hideAuthor} pinned={pinned} />
            <h2
              id={titleId}
              className="font-display text-[17px] leading-snug font-semibold [overflow-wrap:anywhere] sm:text-[19px] compact:text-base compact:sm:text-[17px]"
            >
              <Link href={post.url} onClick={opening} className="focus-ring rounded-sm hover:underline">
                {post.title}
              </Link>
            </h2>
            {post.excerpt ? (
              <p
                className={`text-sm leading-relaxed text-muted-foreground [overflow-wrap:anywhere] compact:hidden sm:line-clamp-2 ${EXCERPT_CLASS[post.mobileMedia]}`}
              >
                {post.excerpt}
              </p>
            ) : null}
            {post.video || post.thumbnailUrl ? (
              <div className="compact:hidden">
                {post.video ? (
                  <CardVideo video={post.video} still={post.thumbnailUrl} eager={eagerImage} />
                ) : post.thumbnailUrl ? (
                  // The picture opens the post (a mouse at once; a finger after the double-tap window), a double tap likes.
                  <DoubleTapLike target={{ author: post.author.name, permlink: post.permlink }} count={post.likeCount} onPictureTap={openFromPicture}>
                    {post.images ? (
                      <CardGallery post={post} images={post.images} alt={imageAlt} eager={eagerImage} onOpen={opening} />
                    ) : (
                      <PictureLink href={post.url} onOpen={opening}>
                        <ContentImage src={post.thumbnailUrl} alt={imageAlt} eager={eagerImage} />
                      </PictureLink>
                    )}
                  </DoubleTapLike>
                ) : null}
              </div>
            ) : null}
          </div>
          {post.thumbnailUrl ? (
            // The compact row's thumbnail: decorative (the title is the link), out of the tab order.
            <Link href={post.url} onClick={opening} tabIndex={-1} aria-hidden className="hidden self-start compact:block">
              <ContentImage src={post.thumbnailUrl} alt="" frame="thumb" />
            </Link>
          ) : null}
        </div>
        {/* Below the thumbnail too, so the compact row's actions have the card's whole width. */}
        <PostActions post={post} />
      </div>
    </Card>
  );
}

/** The card's pictures as a gallery, reporting how far they were browsed (the `gallery` reading signal). */
function CardGallery({ post, images, alt, eager, onOpen }: { post: PostSummary; images: string[]; alt: string; eager: boolean; onOpen: () => void }) {
  const { reached, element } = useGalleryReport(post.author.name, post.permlink);
  return (
    <div ref={element}>
      <ImageCarousel images={images} alt={alt} eager={eager} onShow={reached} href={post.url} onOpen={onOpen} />
    </div>
  );
}
