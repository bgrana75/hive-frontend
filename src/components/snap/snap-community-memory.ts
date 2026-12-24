import { isCommunityName } from "@/domain/content/hive-identifiers";
import { toCommunityRef, type CommunityRef } from "@/domain/community/community";

/**
 * The community an author last chose for a snap, remembered on this device per account
 * (localStorage), so a snap after it names the same community until they pick another. Only the
 * name and title are kept; the rest is rebuilt (`toCommunityRef`). Browser only; never throws.
 */

const KEY_PREFIX = "snap-community:";

export function readSnapCommunity(account: string): CommunityRef | null {
  try {
    const raw = window.localStorage.getItem(KEY_PREFIX + account);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return null;
    const { name, title } = parsed as { name?: unknown; title?: unknown };
    if (typeof name !== "string" || !isCommunityName(name)) return null;
    return toCommunityRef(name, typeof title === "string" ? title : null);
  } catch {
    return null;
  }
}

export function writeSnapCommunity(account: string, community: CommunityRef | null): void {
  try {
    if (community === null) window.localStorage.removeItem(KEY_PREFIX + account);
    else window.localStorage.setItem(KEY_PREFIX + account, JSON.stringify({ name: community.name, title: community.title }));
  } catch {
    // Storage full or blocked: the choice lasts for this page only.
  }
}
