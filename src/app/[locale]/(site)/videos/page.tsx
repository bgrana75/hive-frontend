import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { ScopedPostFeed } from "@/components/post/scoped-post-feed";
import { PageLayout } from "@/components/shell/page-layout";
import { VideoViewTabs } from "@/components/video/video-view-tabs";
import { seoAlternates } from "@/components/seo/seo-metadata";
import { routes } from "@/config/routes";
import { VIDEO_POSTS } from "@/domain/post/post";

type Props = PageProps<"/[locale]/videos">;

/**
 * The Videos section's Videos view (`/videos`): every public post that leads with a video we play,
 * the posts feed's videos scope (Hot and New, the same caps and rules as home, without the
 * per-community cap), filtered to 3Speak's with `?source=3speak`, shown as a grid of video cards
 * (`feedLayoutOf`) across the wide column (no right rail). Shorts is the other view.
 */
export default function VideosPage({ searchParams }: Props) {
  return (
    <PageLayout wide section="videos">
      <Heading />
      <ScopedPostFeed scope={VIDEO_POSTS} searchParams={searchParams} lead={<VideoViewTabs current="videos" />} />
    </PageLayout>
  );
}

async function Heading() {
  const t = await getTranslations("Videos");
  return <h1 className="sr-only">{t("heading")}</h1>;
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Videos");
  return { title: t("heading"), description: t("description"), alternates: await seoAlternates(routes.videos(), "localised") };
}
