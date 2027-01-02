import { getTranslations } from "next-intl/server";

import { FeedSourceProvider } from "@/components/reading/feed-source";
import { getMoreVideos } from "@/domain/post/more-videos.data";
import type { PostSummary } from "@/domain/post/post";

import { VideoCard } from "./video-card";

/**
 * A watch page's "More videos" (docs/UI_DESIGN.md "Watch page"): the same author's videos, then the
 * same community's, then Hot videos, from our mirror only (`getMoreVideos`), as compact VideoCards.
 * Nothing when there are none. The page puts it in the right column on wide screens and under the
 * description on narrower ones (both may be in the page, one hidden by CSS, so it uses no id); the
 * caller gives it a Suspense and an error boundary.
 */
export async function MoreVideos({ post, reference }: { post: Pick<PostSummary, "author" | "permlink" | "community">; reference: string }) {
  const videos = await getMoreVideos(post);
  return <MoreVideosList videos={videos} reference={reference} />;
}

/** The list itself (no data read): MoreVideos, and /dev/ui over recorded posts. Nothing when empty. */
export async function MoreVideosList({ videos, reference }: { videos: readonly PostSummary[]; reference: string }) {
  if (videos.length === 0) return null;
  const t = await getTranslations("Videos.watch");
  return (
    <section aria-label={t("more")} data-slot="more-videos" className="flex flex-col gap-3 px-3 sm:px-0">
      <h2 className="font-display text-base font-semibold">{t("more")}</h2>
      <FeedSourceProvider source="more-videos">
        <div className="flex flex-col gap-3">
          {videos.map((video) => (
            <VideoCard key={video.id} post={video} reference={reference} layout="row" />
          ))}
        </div>
      </FeedSourceProvider>
    </section>
  );
}
