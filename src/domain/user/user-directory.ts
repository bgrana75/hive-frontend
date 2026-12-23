import { ACCOUNT_NAME_MAX_LENGTH } from "@/domain/content/hive-identifiers";
import { foldText } from "@/lib/fold-text";

import type { UserRef } from "./user";

/**
 * Finding people by name: the DTO a "people" result carries and the pure matching rules. The DAL
 * is `user-directory.data.ts`. Pure; runs on the server and in the browser.
 *
 * Built on UserRef (the existing user DTO) until the full `User` with its display name lands with
 * the profile page (PLAN 2.1); then `displayName` should come from that one mapper.
 */

/** A person in search results and suggestions. */
export interface PersonResult {
  user: UserRef;
  /** The profile's display name (posting_json_metadata.profile.name), cleaned; null when none or the same as the name. */
  displayName: string | null;
  /** Followers as hivemind counts them; null when not read. */
  followers: number | null;
  /** Posts and snaps in our mirror (the last RETENTION_DAYS); 0 when the account has none. */
  recentPosts: number;
}

/** Longest display name shown. */
export const DISPLAY_NAME_MAX_LENGTH = 40;

/** The ONE place a raw profile name becomes a display name: trimmed, spaces collapsed, bounded; null when empty or equal to the account name. */
export function cleanDisplayName(raw: string | null | undefined, account: string): string | null {
  if (typeof raw !== "string") return null;
  // Control characters and invisible format characters (bidi overrides, zero-width) are dropped.
  const cleaned = raw.replace(/[\p{Cc}\p{Cf}]/gu, "").replace(/\s+/g, " ").trim().slice(0, DISPLAY_NAME_MAX_LENGTH).trim();
  if (cleaned === "" || cleaned.toLowerCase() === account) return null;
  return cleaned;
}

/**
 * What a typed text can be as the start of an account name: lower case, without a leading "@",
 * only the characters names use; null when it cannot be one (spaces, other symbols, too long).
 */
export function accountPrefixOf(text: string): string | null {
  const prefix = text.trim().replace(/^@/, "").toLowerCase();
  return /^[a-z0-9][a-z0-9.-]*$/.test(prefix) && prefix.length <= ACCOUNT_NAME_MAX_LENGTH ? prefix : null;
}

/**
 * How a known account matches a typed text: its name starts with it ("name"), or its display name
 * contains it, accents ignored ("display"); null when neither. Built once per text.
 */
export function personMatcher(text: string): (person: { name: string; displayName: string | null }) => "name" | "display" | null {
  const prefix = accountPrefixOf(text);
  const folded = foldText(text.trim().replace(/^@/, ""));
  return (person) => {
    if (prefix !== null && person.name.startsWith(prefix)) return "name";
    if (folded.length >= 2 && person.displayName !== null && foldText(person.displayName).includes(folded)) return "display";
    return null;
  };
}
