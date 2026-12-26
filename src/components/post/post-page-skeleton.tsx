"use client";

import { useSyncExternalStore } from "react";

import { useNavPathname } from "@/components/shell/nav-location";

import { PostDetailSkeleton } from "./post-detail-skeleton";
import { postSkeletonLayout, pressedPost, subscribePostOpening } from "./post-layout-hint";
import { PostWatchSkeleton } from "./post-watch-skeleton";

const noHint = () => null;

/**
 * The post page while it loads, in the layout it will most likely have: a watch page when the card
 * pressed to open it leads with a video (`notePostOpening`), else the article. The server's HTML and
 * a first load show the article (nothing was pressed).
 */
export function PostPageSkeleton() {
  const path = useNavPathname();
  const pressed = useSyncExternalStore(subscribePostOpening, pressedPost, noHint);
  return postSkeletonLayout(path, pressed) === "watch" ? <PostWatchSkeleton /> : <PostDetailSkeleton />;
}
