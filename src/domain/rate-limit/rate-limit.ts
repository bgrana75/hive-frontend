/**
 * The one rate limiter's policies and window maths (fixed windows). Pure; the counter lives in our
 * database (`rate-limit.data.ts`), so limits hold across restarts and across server processes.
 */

export interface RateLimitPolicy {
  /** Requests allowed per window. */
  limit: number;
  windowMs: number;
}

/** Every limit in the app, in one place. Keys are "<bucket>:<subject>". */
export const RATE_LIMITS = {
  /** Login challenges per IP address. */
  loginChallengeIp: { limit: 20, windowMs: 10 * 60_000 },
  /** Login challenges per Hive account (someone typing another person's name). */
  loginChallengeAccount: { limit: 10, windowMs: 10 * 60_000 },
  /** Signature submissions per IP address. */
  loginAttemptIp: { limit: 30, windowMs: 10 * 60_000 },
  /** Like records per logged-in account. A real user taps far fewer. */
  likeRecord: { limit: 120, windowMs: 60_000 },
  /** Viewer like-state reads per logged-in account (one per feed page or thread). */
  likeState: { limit: 240, windowMs: 60_000 },
  /** Transactions the server signs per account (a like batch is one). A real user taps far fewer. */
  serverSignAccount: { limit: 30, windowMs: 60_000 },
  /** Transactions the server signs for everyone together: a ceiling on what a leaked session or a bug can do. */
  serverSignGlobal: { limit: 600, windowMs: 60_000 },
  /**
   * Per action, per account, on top of serverSignAccount (docs/AUTH.md §9). Sized for a busy human
   * and to cap what a stolen session could make the server sign before the session or the grant is
   * revoked: a 100 % vote spends 2 % of the voting mana (which regains 20 % a day), so 200 votes a
   * day is far beyond real use but bounds the damage; comments cost the most Resource Credits and
   * carry the user's name, so they are capped hardest. The chain itself allows one comment and
   * one vote every 3 seconds.
   */
  voteMinute: { limit: 10, windowMs: 60_000 },
  voteDay: { limit: 200, windowMs: 86_400_000 },
  commentMinute: { limit: 6, windowMs: 60_000 },
  commentDay: { limit: 100, windowMs: 86_400_000 },
  deleteCommentMinute: { limit: 10, windowMs: 60_000 },
  /**
   * New root posts: the chain allows one per 5 minutes per account, so a busy human never meets
   * the first; the daily cap bounds what a stolen session can publish under the user's name.
   * Edits of posts count as comments (commentMinute, commentDay).
   */
  postFiveMinutes: { limit: 1, windowMs: 5 * 60_000 },
  postDay: { limit: 10, windowMs: 86_400_000 },
  /** Follows, unfollows, joins and leaves together. */
  socialMinute: { limit: 20, windowMs: 60_000 },
  socialDay: { limit: 300, windowMs: 86_400_000 },
  /**
   * Reblogs and their undos the server signs per account: each puts a post in every follower's
   * feed, so the daily cap is well below follows'.
   */
  reblogMinute: { limit: 10, windowMs: 60_000 },
  reblogDay: { limit: 100, windowMs: 86_400_000 },
  /**
   * Cross-posts the server signs per account, on top of the root-post limit they share with new
   * posts (postFiveMinutes: the chain's own one per 5 minutes). Each lands in a community's feed, so
   * the caps are low: a few an hour, 10 a day (spam into many communities is the risk).
   */
  crossPostHour: { limit: 4, windowMs: 3_600_000 },
  crossPostDay: { limit: 10, windowMs: 86_400_000 },
  /** Cross-post checks from the dialog (one per submit, before the wallet or the server signs), per account. */
  crossPostCheck: { limit: 30, windowMs: 60_000 },
  /**
   * "Anything newer?" checks of a per-user feed (Following, For you) and the fresh first page when
   * the reader presses "New posts", per account. The browser checks at most once a minute per list
   * (docs/UI_DESIGN.md "Interactions"), so this only bounds several tabs or a misbehaving client.
   */
  listFresh: { limit: 12, windowMs: 60_000 },
  /** Pages of a post's rebloggers list (public; per account, or per IP when logged out). */
  rebloggers: { limit: 120, windowMs: 60_000 },
  /** Records of what a user's own wallet broadcast (pending state, signals), per account. */
  postingRecord: { limit: 120, windowMs: 60_000 },
  /** Reward claims the server signs per account (a claim is needed at most every few minutes). */
  claimRewardsHour: { limit: 10, windowMs: 3_600_000 },
  claimRewardsDay: { limit: 50, windowMs: 86_400_000 },
  /**
   * Profile updates the server signs per account: someone editing tries a few saves in a row, so
   * 10 an hour is ample; 30 a day bounds what a stolen session could rewrite.
   */
  profileUpdateHour: { limit: 10, windowMs: 3_600_000 },
  profileUpdateDay: { limit: 30, windowMs: 86_400_000 },
  /** "Is my profile update in Hive's database yet?" checks, per account (one every few seconds for a minute). */
  profileUpdateCheck: { limit: 60, windowMs: 60_000 },
  /** Reads of the user's own current profile from the chain right before saving it, per account. */
  profileEditRead: { limit: 30, windowMs: 60_000 },
  /** Viewer vote / follow / community state reads per account (one per page). */
  viewerState: { limit: 240, windowMs: 60_000 },
  /** Pages of an item's voters list (public; per account, or per IP when logged out). */
  voters: { limit: 120, windowMs: 60_000 },
  /** Vote count requests (public; one or two per feed page, up to 100 items each), per account or IP. */
  voteCounts: { limit: 240, windowMs: 60_000 },
  /** Pages of an item's likers list (public; per account, or per IP when logged out). */
  likers: { limit: 120, windowMs: 60_000 },
  /** The viewer's voting power, per account (read when they first vote on a page). */
  votePower: { limit: 60, windowMs: 60_000 },
  /** The header's resource bars, per account: once per page load, after own actions and every few minutes while visible. */
  viewerMana: { limit: 30, windowMs: 60_000 },
  /** Community searches from the post composer's picker, per account or IP (typing is debounced). */
  communitySearch: { limit: 120, windowMs: 60_000 },
  /**
   * Feed pages past the mirror (a community's or topic's New, an author's posts: one HafSQL read
   * each unless cached), per account or IP. A reader presses Load more a few times a minute; this
   * keeps a crawler from walking every community's history through us.
   */
  feedArchive: { limit: 30, windowMs: 60_000 },
  /**
   * KE ratios read from a reputation badge's popover (one Hive API call per account an hour, cached),
   * per account or IP: a reader hovers a few authors a minute.
   */
  authorKe: { limit: 60, windowMs: 60_000 },
  /** Search result pages, per account or IP (src/domain/search). A person reads far fewer. */
  search: { limit: 60, windowMs: 60_000 },
  /** As-you-type search suggestions, per account or IP (debounced, so a few per typed word). */
  searchSuggest: { limit: 240, windowMs: 60_000 },
  /** "Is my post on chain yet?" checks after publishing, per account (one every few seconds for a minute or two). */
  postPublishCheck: { limit: 60, windowMs: 60_000 },
  /** Composer previews rendered by the server, per account. */
  contentPreview: { limit: 60, windowMs: 60_000 },
  /** "Can I still delete this?" reads before the delete dialog's button, per account. */
  contentDeletionCheck: { limit: 30, windowMs: 60_000 },
  /** "Does this account exist?" checks from the wallet's transfer forms, per account (typing is debounced). */
  walletRecipientCheck: { limit: 60, windowMs: 60_000 },
  /** The viewer's own wallet read for an action dialog outside the wallet page (Tip), per account. */
  walletRead: { limit: 60, windowMs: 60_000 },
  /** Wallet refreshes after the owner's own transactions, per account. */
  walletRefresh: { limit: 30, windowMs: 60_000 },
  /**
   * Governance lists after the viewer's own vote (their state and the public list expire), per
   * account: a vote is followed by two refreshes, so 20 a minute is ample and keeps one account from
   * churning the shared list cache.
   */
  governanceRefresh: { limit: 20, windowMs: 60_000 },
  /** Later pages of the witnesses and proposals lists and witness lookups by name (public), per account or IP. */
  governanceRead: { limit: 60, windowMs: 60_000 },
  /** Reading reports (impressions, opens, reading time) per account; the browser sends one every 10 s at most while reading. */
  readingReport: { limit: 60, windowMs: 60_000 },
  /** Saves and unsaves per account. */
  bookmark: { limit: 60, windowMs: 60_000 },
  /** "Not interested" marks and undos per account (as saves: one press each). */
  notInterested: { limit: 60, windowMs: 60_000 },
  /**
   * Draft and template writes per account (auto-save, delete, rename). The composer saves at most
   * once every 2 s while the author types, plus on leaving the page: about 30 a minute at most.
   */
  draftWrite: { limit: 60, windowMs: 60_000 },
  /** Draft and template reads from the composer (open one, the templates list), per account. */
  draftRead: { limit: 60, windowMs: 60_000 },
  /** Reading-privacy changes (personalisation on / off, clearing the history) per account. */
  readingPrivacy: { limit: 20, windowMs: 60_000 },
  /** Content choices (Settings → Content: automated comments and snaps) per account. */
  contentPreferences: { limit: 20, windowMs: 60_000 },
  /**
   * Image uploads (docs/AUTH.md §9 "Image uploads"). The hoster counts every upload against the
   * app account, so all users share one quota there (300 a week in its default config, when it is
   * enforced): per account, a few posts' worth of pictures; globally, a ceiling well under what
   * one minute or one day can take from the shared quota.
   */
  imageUploadTenMinutes: { limit: 10, windowMs: 10 * 60_000 },
  imageUploadDay: { limit: 50, windowMs: 86_400_000 },
  imageUploadGlobalMinute: { limit: 20, windowMs: 60_000 },
  imageUploadGlobalDay: { limit: 300, windowMs: 86_400_000 },
  /**
   * Video upload tokens (docs/AUTH.md §9 "Video uploads"): each one lets the browser send up to
   * 1 GiB to 3Speak under our app's key, and their encoders are shared by everyone. Per account, a
   * few retries' worth an hour; for everyone, a ceiling on what a bug or a stolen session can spend.
   */
  videoTokenHour: { limit: 6, windowMs: 3_600_000 },
  videoTokenDay: { limit: 20, windowMs: 86_400_000 },
  videoTokenGlobalMinute: { limit: 10, windowMs: 60_000 },
  videoTokenGlobalDay: { limit: 300, windowMs: 86_400_000 },
  /** "My upload finished" and "I cancelled it" reports, per account. */
  videoUploadReport: { limit: 30, windowMs: 60_000 },
  /** Google sign-ins started per IP address. */
  googleSignInIp: { limit: 30, windowMs: 10 * 60_000 },
  /** Link challenges per Google account. */
  linkChallengeGoogle: { limit: 10, windowMs: 10 * 60_000 },
  /**
   * Account creation requests (docs/AUTH.md §10). Each Google account and mailbox can create once
   * anyway (database constraints); these bound how fast anyone can try: per IP, per Google account
   * (cancel and ask again), and for everyone together (tokens are about one a day).
   */
  accountRequestIp: { limit: 3, windowMs: 86_400_000 },
  accountRequestGoogle: { limit: 5, windowMs: 86_400_000 },
  accountRequestGlobal: { limit: 50, windowMs: 86_400_000 },
  /** Name availability checks while typing (debounced), per Google account. */
  accountNameCheck: { limit: 60, windowMs: 60_000 },
  /** Reads of one's own request status (the waiting page polls lightly), per Google account. */
  accountCreationStatus: { limit: 30, windowMs: 60_000 },
} as const satisfies Record<string, RateLimitPolicy>;

export type RateLimitBucket = keyof typeof RATE_LIMITS;

/** The longest window of any policy: the sweep keeps counters at least this long. */
export const LONGEST_WINDOW_MS = Math.max(...Object.values(RATE_LIMITS).map(({ windowMs }) => windowMs));

/** Start of the window containing `now`. */
export function windowStart(now: Date, windowMs: number): Date {
  return new Date(Math.floor(now.getTime() / windowMs) * windowMs);
}

/** Seconds until the window containing `now` ends (for a "try again in" message). */
export function retryAfterSeconds(now: Date, windowMs: number): number {
  return Math.max(1, Math.ceil((windowStart(now, windowMs).getTime() + windowMs - now.getTime()) / 1000));
}
