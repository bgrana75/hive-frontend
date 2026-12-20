/**
 * The one home for the site's URLs. No component or mapper builds a path by hand: they call these
 * builders, so moving a page is a one-file edit. Pure; safe on the server and in the browser.
 *
 * Posts and profiles use Hive's own URL shape (`/@author/permlink`, `/@account`), so links copied
 * from other Hive front-ends keep working. Next.js treats a folder named `@x` as a parallel-route
 * slot, so `next.config.ts` rewrites these public paths to `/post/…` and `/user/…`
 * (`HIVE_PATH_REWRITES` below is the single list it uses).
 */

// Relative, not "@/…": next.config.ts imports this file before path aliases exist.
import { POST_SORTS, type PostSort } from "../domain/post/post";

const segment = (value: string) => encodeURIComponent(value);

export const routes = {
  home: () => "/",
  /** The Posts home feed in a sort order. The default sort has the bare URL. */
  postsFeed: (sort: PostSort = POST_SORTS[0]) => (sort === POST_SORTS[0] ? "/" : `/?sort=${sort}`),
  snaps: () => "/snaps",
  post: (author: string, permlink: string) => `/@${segment(author)}/${segment(permlink)}`,
  user: (account: string) => `/@${segment(account)}`,
  community: (name: string) => `/c/${segment(name)}`,
  communities: () => "/communities",
  topic: (tag: string) => `/t/${segment(tag)}`,
  search: (query?: string) => (query ? `/search?q=${encodeURIComponent(query)}` : "/search"),
  login: () => "/login",
  createPost: () => "/submit",
  alerts: () => "/notifications",
  forYou: () => "/for-you",
  following: () => "/following",
} as const;

/** Public Hive-style paths → the route folders that serve them (used by next.config.ts rewrites). */
export const HIVE_PATH_REWRITES = [
  { source: "/@:author/:permlink", destination: "/post/:author/:permlink" },
  { source: "/@:account", destination: "/user/:account" },
] as const;
