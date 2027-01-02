/**
 * The sections of a profile page, as URL segments (`/@alice/snaps`). Posts is the bare profile URL.
 * The Wallet tab is only a link here; its page is built separately. Followers and Following are
 * lists reached from the header's counts, not tabs.
 *
 * No imports: src/config/routes.ts (which next.config loads without path aliases) uses it.
 */
export const PROFILE_TABS = ["posts", "snaps", "comments", "likes", "communities", "governance", "wallet"] as const;
export type ProfileTab = (typeof PROFILE_TABS)[number];

export const PROFILE_LISTS = ["followers", "following"] as const;
export type ProfileList = (typeof PROFILE_LISTS)[number];

/** Every profile sub-path (`/@alice/<segment>`): what the rewrite sends to the profile's route folders. */
export const PROFILE_SEGMENTS: readonly string[] = [...PROFILE_TABS.filter((tab) => tab !== "posts"), ...PROFILE_LISTS];

/**
 * The Posts tab's two views (`?view=blog`): the account's own posts (default, reaching back past the
 * mirror), or its blog as Hive front-ends show it, its posts and the posts it reblogged, from the
 * mirror's 30 days.
 */
export const PROFILE_POST_VIEWS = ["posts", "blog"] as const;
export type ProfilePostView = (typeof PROFILE_POST_VIEWS)[number];
export const parseProfilePostView = (value: unknown): ProfilePostView => (value === "blog" ? "blog" : "posts");
