import { z } from "zod";

import { bridgeSubscriptionsSchema, MAX_ACCOUNT_COMMUNITIES, subscriptionsOfBridge, type Subscription } from "@/domain/community/community";
import type { ProfileList } from "@/domain/user/profile-tabs";
import { USER_LIST_PAGE_SIZE, type UserListPage } from "@/domain/user/user";
import { bridgeProfileRow, bridgeProfileSchema, followListMethod, followListSchema, followNamesOf, toUser } from "@/domain/user/user-map";

import { hiveApi, type HiveApi } from "./hive-api";

/**
 * A profile's lists read by the reader's browser from public Hive API nodes (docs/HAFSQL_NOTES.md
 * §20), over the same pure mappers as the server's Hive API fallback (user-map.ts, community.ts).
 */

/**
 * One page of who follows `account` (`followers`) or whom it follows (`following`), in the node's
 * order (by name), after `cursor` (the last name read; the node's start is inclusive, so it is asked
 * for one more and the first dropped), each account with its profile (`bridge.get_profiles`).
 */
export async function readFollowList(account: string, list: ProfileList, cursor: string | null, api: HiveApi = hiveApi()): Promise<UserListPage> {
  const limit = USER_LIST_PAGE_SIZE + (cursor ? 1 : 0);
  const rows = await api.call(followListMethod(list), [account, cursor ?? "", "blog", limit], followListSchema);
  const names = followNamesOf(rows, list).filter((name) => name !== cursor);
  if (names.length === 0) return { users: [], nextCursor: null };
  const profiles = await api.call("bridge.get_profiles", { accounts: names }, z.array(bridgeProfileSchema));
  const byName = new Map(profiles.map((profile) => [profile.name, toUser(bridgeProfileRow(profile))]));
  return { users: names.flatMap((name) => byName.get(name) ?? []), nextCursor: rows.length < limit ? null : (names.at(-1) ?? null) };
}

/** The communities `account` subscribes to, in the bridge's order, at most MAX_ACCOUNT_COMMUNITIES. */
export async function readSubscriptions(account: string, api: HiveApi = hiveApi()): Promise<Subscription[]> {
  return subscriptionsOfBridge(await api.call("bridge.list_all_subscriptions", { account }, bridgeSubscriptionsSchema), MAX_ACCOUNT_COMMUNITIES);
}
