import type { PostLayout } from "@/domain/post/post";

/**
 * Which layout the post page about to open will have, as far as the card the reader pressed knows
 * (a post leading with a video opens as a watch page, `postLayoutOf`), so the page's skeleton has
 * that shape at the press (`PostPageSkeleton`). Only a hint: the page itself decides. Browser only;
 * the server and a first load show the article's skeleton.
 */
let hint: { url: string; layout: PostLayout } | null = null;
const listeners = new Set<() => void>();

/** A card's link to `url` was pressed; `video`: the post leads with one. */
export function notePostOpening(url: string, video: boolean): void {
  hint = { url, layout: video ? "watch" : "article" };
  listeners.forEach((listener) => listener());
}

/** A post's path as the browser shows it (`/@author/permlink`), also from the route's own form (`/post/author/permlink`). */
const postPath = (path: string) => path.replace(/^\/post\//, "/@");

/** The skeleton's layout for the page at `path` (the path without its locale): the pressed card's hint for it, else the article. */
export function postSkeletonLayout(path: string, pressed: { url: string; layout: PostLayout } | null = hint): PostLayout {
  return pressed !== null && postPath(pressed.url) === postPath(path) ? pressed.layout : "article";
}

export function subscribePostOpening(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const pressedPost = () => hint;
