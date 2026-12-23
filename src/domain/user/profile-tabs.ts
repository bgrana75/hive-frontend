/**
 * The sections of a profile page, as URL segments (`/@alice/snaps`). Posts is the bare profile URL.
 * The Wallet tab is only a link here; its page is built separately. Followers and Following are
 * lists reached from the header's counts, not tabs.
 *
 * No imports: src/config/routes.ts (which next.config loads without path aliases) uses it.
 */
export const PROFILE_TABS = ["posts", "snaps", "comments", "likes", "communities", "wallet"] as const;
export type ProfileTab = (typeof PROFILE_TABS)[number];

export const PROFILE_LISTS = ["followers", "following"] as const;
export type ProfileList = (typeof PROFILE_LISTS)[number];

/** Every profile sub-path (`/@alice/<segment>`): what the rewrite sends to the profile's route folders. */
export const PROFILE_SEGMENTS: readonly string[] = [...PROFILE_TABS.filter((tab) => tab !== "posts"), ...PROFILE_LISTS];
