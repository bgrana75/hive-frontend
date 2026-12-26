/**
 * The posts feed's view, remembered per device: "card" (the approved card: excerpt and large picture)
 * or "compact" (Reddit's compact row: title, meta line, a small thumbnail, the action row). Default card.
 *
 * Stored like the theme (src/components/theme): in localStorage, applied before the first paint by a
 * head script as `data-post-view` on <html>, which the `compact:` variant in globals.css reads. So the
 * server's HTML stays the same for every reader (public feeds stay cached and prerendered, nothing is
 * keyed per user or read from a cookie) and a compact reader never sees the cards flash first. Pure:
 * the script text and the parsing; the browser side is `usePostView` (use-post-view.ts).
 */
export const POST_VIEWS = ["card", "compact"] as const;
export type PostView = (typeof POST_VIEWS)[number];

export const DEFAULT_POST_VIEW: PostView = "card";
export const POST_VIEW_STORAGE_KEY = "post-view";
export const POST_VIEW_ATTRIBUTE = "data-post-view";

export function isPostView(value: unknown): value is PostView {
  return typeof value === "string" && (POST_VIEWS as readonly string[]).includes(value);
}

/** The stored view, or the default for anything else (nothing stored, an old or foreign value). */
export function postViewOf(stored: string | null): PostView {
  return isPostView(stored) ? stored : DEFAULT_POST_VIEW;
}

/**
 * Runs in <head> before the first paint: marks <html> with the stored view when it is not the
 * default (the card layout needs no attribute). Same key and rule as `postViewOf`.
 */
export function postViewScript(): string {
  return `(function(){try{var v=localStorage.getItem(${JSON.stringify(POST_VIEW_STORAGE_KEY)});if(v!==${JSON.stringify(
    DEFAULT_POST_VIEW,
  )}&&${JSON.stringify(POST_VIEWS)}.indexOf(v)>=0)document.documentElement.setAttribute(${JSON.stringify(POST_VIEW_ATTRIBUTE)},v)}catch(e){}})()`;
}
