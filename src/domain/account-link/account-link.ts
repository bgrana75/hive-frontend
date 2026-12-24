import type { AuthorityState } from "@/domain/app-authority/app-authority";

/**
 * Linking a Hive account to a Google sign-in (docs/AUTH.md §3, §7). Pure: the refusal codes and
 * the rules both sides need. The DAL is `account-link.data.ts`; the database enforces the one-to-one
 * rules with unique constraints (account_link), this code only explains a refusal.
 */

/**
 * Why a link was refused, one message each (`Settings.link.errors`):
 * - `google-already-linked`: this Google account already has a Hive account linked (unlink first);
 * - `account-linked-elsewhere`: this Hive account is linked to another Google account (shown only
 *   after the user proved they control the Hive account, so it reveals nothing to strangers);
 * - `email-alias-in-use`: another Google account with an alias of this email has a link;
 * - `reauth-required`: linking, unlinking and granting need a recent Google sign-in;
 * - `creation-pending`: this Google account is waiting for a new account the app creates for it
 *   (docs/AUTH.md §10); it cannot link another until that ends (or is cancelled);
 * - `custodial`: the linked account is held in custody by the app (it has no keys of its own yet),
 *   so unlinking it would lock its owner out; claiming the keys comes first.
 */
export const LINK_REFUSALS = ["google-already-linked", "account-linked-elsewhere", "email-alias-in-use", "reauth-required", "creation-pending", "custodial"] as const;
export type LinkRefusal = (typeof LINK_REFUSALS)[number];

/** What the settings page shows about a signed-in user's link and the app account's authority. */
export interface LinkSettings {
  /** The Google email (its owner only), or null for a wallet login. */
  email: string | null;
  /** The linked (Google) or logged-in (wallet) Hive account; null for a Google sign-in without a link. */
  account: string | null;
  /** Whether the Google sign-in is recent enough to link, unlink or grant without signing in again. */
  recentSignIn: boolean;
  /** The app account's posting authority over `account` on chain, whatever the session kind; null without an account. */
  authority: AuthorityState | null;
}
