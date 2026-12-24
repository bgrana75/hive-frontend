/**
 * The identifiers of Hive content: account names, permlinks and community names. The one copy of each rule.
 *
 * No imports: src/config/routes.ts (which next.config loads without path aliases) uses it too.
 */

const SEGMENT = /^[a-z][a-z0-9-]*[a-z0-9]$/;

export const ACCOUNT_NAME_MIN_LENGTH = 3;
export const ACCOUNT_NAME_MAX_LENGTH = 16;

/**
 * Whether `name` is a valid Hive account name, by the chain's own rule (`is_valid_account_name` in
 * hived, `detail::check_account_name` in libraries/protocol/authority.cpp, read 2026-12-23): 3–16
 * characters, dot-separated segments of at least 3 characters, each starting with a lower-case
 * letter, ending with a lower-case letter or digit, with lower-case letters, digits and hyphens in
 * between (consecutive hyphens are allowed by the chain). Written lower case, without "@".
 * Account creation adds its own, stricter policy on top (`account-name-policy.ts`).
 */
export function isAccountName(name: string): boolean {
  if (name.length < ACCOUNT_NAME_MIN_LENGTH || name.length > ACCOUNT_NAME_MAX_LENGTH) return false;
  return name
    .split(".")
    .every((segment) => segment.length >= ACCOUNT_NAME_MIN_LENGTH && SEGMENT.test(segment));
}

/**
 * Whether `permlink` can be a Hive permlink: what the chain accepts (at most 256 characters of
 * lower-case letters, digits and hyphens; older content also has dots and underscores).
 */
export function isPermlink(permlink: string): boolean {
  return /^[a-z0-9-][a-z0-9._-]{0,255}$/.test(permlink);
}

/** Whether `name` is a community's name (`hive-NNNNNN`): the one copy of the rule (`communityOf`, routes). */
export const isCommunityName = (name: string): boolean => /^hive-\d+$/.test(name);
