"use client";

import { useSyncExternalStore } from "react";

import type { PostLayout } from "@/domain/post/post";

import { PostDetailSkeleton } from "./post-detail-skeleton";
import { currentPostSkeletonLayout, subscribePostOpening } from "./post-layout-hint";
import { PostWatchSkeleton } from "./post-watch-skeleton";

const serverLayout = (): PostLayout => "article";

/**
 * The post page while it loads, in the layout it will most likely have: a watch page when the card
 * just pressed to open it leads with a video (`notePostOpening`), else the article. The server's HTML
 * and a first load show the article (nothing was pressed). Reads no request data, so it can be the
 * prerendered shell's fallback.
 */
export function PostPageSkeleton() {
  const layout = useSyncExternalStore(subscribePostOpening, currentPostSkeletonLayout, serverLayout);
  return layout === "watch" ? <PostWatchSkeleton /> : <PostDetailSkeleton />;
}
