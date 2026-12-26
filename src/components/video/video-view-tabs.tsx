"use client";

import { useTranslations } from "next-intl";

import { LinkTabs } from "@/components/ui/nav";
import { routes } from "@/config/routes";

export const VIDEO_VIEWS = ["videos", "shorts"] as const;
export type VideoView = (typeof VIDEO_VIEWS)[number];

const VIEW_HREF: Readonly<Record<VideoView, string>> = { videos: routes.videos(), shorts: routes.shorts() };

/**
 * The Videos section's two views as link tabs: Videos (posts that lead with a video, `/videos`) and
 * Shorts (3Speak's vertical videos, one at a time, `/videos/shorts`). The pressed one shows at once
 * (LinkTabs).
 */
export function VideoViewTabs({ current }: { current: VideoView }) {
  const t = useTranslations("Videos");
  const tabs = VIDEO_VIEWS.map((value) => ({ value, href: VIEW_HREF[value], label: t(`views.${value}`) }));
  return <LinkTabs label={t("viewLabel")} tabs={tabs} current={current} tone="section" />;
}

/** The Shorts view's sticky header: the view switch alone, where the Videos view's tab row puts it (`.hc-shorts-head`). */
export function ShortsViewHead() {
  return (
    <div className="hc-shorts-head">
      <VideoViewTabs current="shorts" />
    </div>
  );
}
