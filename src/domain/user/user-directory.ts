import { ACCOUNT_NAME_MAX_LENGTH } from "@/domain/content/hive-identifiers";
import { foldText } from "@/lib/fold-text";

import type { User } from "./user";

/**
 * Finding people by name: the DTO a "people" result carries and the pure matching rules. The DAL
 * is `user-directory.data.ts`. Pure; runs on the server and in the browser.
 */

/**
 * A person in search results and suggestions: the `User` (built by the one mapper, `toUser`) plus
 * what a search knows about them. The one user row (`UserRow`) shows these facts when present.
 */
export interface PersonResult extends User {
  /** Followers as hivemind counts them; null when not read. */
  followers: number | null;
  /** Posts and snaps in our mirror (the last RETENTION_DAYS); 0 when the account has none. */
  recentPosts: number;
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
 * (when it has one of its own, not the name again) contains it, accents ignored ("display"); null
 * when neither. Built once per text.
 */
export function personMatcher(text: string): (person: Pick<User, "name" | "displayName">) => "name" | "display" | null {
  const prefix = accountPrefixOf(text);
  const folded = foldText(text.trim().replace(/^@/, ""));
  return (person) => {
    if (prefix !== null && person.name.startsWith(prefix)) return "name";
    if (folded.length >= 2 && person.displayName !== person.name && foldText(person.displayName).includes(folded)) return "display";
    return null;
  };
}
