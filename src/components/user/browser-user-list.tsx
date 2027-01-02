"use client";

import { useTranslations } from "next-intl";

import { ChainReadFailed } from "@/components/chain/chain-read-failed";
import { useChainRead } from "@/components/chain/use-chain-read";
import type { ProfileList } from "@/domain/user/profile-tabs";

import { UserList, UserListSkeleton } from "./user-list";

/**
 * A followers or following list read by the reader's browser from public Hive API nodes
 * (`readFollowList`, docs/HAFSQL_NOTES.md §20), in the node's order (by name), shown by the one
 * `UserList`; Load more reads on from the last name.
 */
export function BrowserUserList({ account, list }: { account: string; list: ProfileList }) {
  const t = useTranslations("Profile");
  const first = useChainRead(`${account}:${list}`, async () => {
    const { readFollowList } = await import("@/client-chain/account-reads");
    return readFollowList(account, list, null);
  });
  if (first.status === "loading" || first.status === "missing") return <UserListSkeleton />;
  if (first.status === "failed") return <ChainReadFailed retry={first.retry} />;
  return (
    <UserList
      account={account}
      list={list}
      initialPage={first.value}
      source={{
        key: `browser-users:${account}:${list}`,
        load: async (cursor) => {
          const { readFollowList } = await import("@/client-chain/account-reads");
          return readFollowList(account, list, cursor).then(
            (data) => ({ success: true, data }),
            () => ({ success: false, error: t("loadMoreError") }),
          );
        },
      }}
    />
  );
}
