import type { PostLayout } from "@/domain/post/post";

/**
 * Which layout the post page about to open will have, as far as the card the reader pressed knows
 * (a post leading with a video opens as a watch page, `postLayoutOf`), so the page's skeleton has
 * that shape at the press (`PostPageSkeleton`). Only a hint, kept for a few seconds (the skeleton
 * shows right after the press; a later navigation from elsewhere must not inherit it): the page
 * itself decides. Browser only; the server and a first load show the article's skeleton.
 */
export interface PressedPost {
  layout: PostLayout;
  /** ms, when the card was pressed. */
  at: number;
}

/** How long a press shapes the post page's skeleton. */
export const POST_HINT_MS = 5_000;

let hint: PressedPost | null = null;
const listeners = new Set<() => void>();

/** A card's link to a post was pressed; `video`: the post leads with one. */
export function notePostOpening(video: boolean, now = Date.now()): void {
  hint = { layout: video ? "watch" : "article", at: now };
  listeners.forEach((listener) => listener());
}

/** The skeleton's layout: the pressed card's, while recent, else the article. Pure. */
export function postSkeletonLayout(pressed: PressedPost | null, now: number): PostLayout {
  return pressed !== null && now - pressed.at <= POST_HINT_MS ? pressed.layout : "article";
}

export function subscribePostOpening(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** The layout for the skeleton shown now (a string, so a snapshot compares by value). */
export const currentPostSkeletonLayout = (): PostLayout => postSkeletonLayout(hint, Date.now());
