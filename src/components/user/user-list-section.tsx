import { getTranslations } from "next-intl/server";

import { DegradedNotice } from "@/components/shell/degraded-notice";
import { readsChainInBrowser } from "@/domain/source/source.data";
import type { ProfileList } from "@/domain/user/profile-tabs";
import { getUserList } from "@/domain/user/user.data";

import { BrowserUserList } from "./browser-user-list";
import { UserList } from "./user-list";

/**
 * A profile's followers or following tab body: its heading, the first page, and the notice when the
 * page is degraded. An anonymous reader's browser reads the list itself (`readsChainInBrowser`,
 * docs/HAFSQL_NOTES.md §20).
 */
export async function UserListSection({ account, list }: { account: string; list: ProfileList }) {
  const t = await getTranslations("Profile");
  return (
    <>
      <h2 className="px-3 text-base font-semibold sm:px-0">{t(`lists.${list}.title`, { name: account })}</h2>
      {(await readsChainInBrowser()) ? <BrowserUserList account={account} list={list} /> : <ServerUserList account={account} list={list} />}
    </>
  );
}

/** The list from the server's DAL, with the notice when the page is degraded. */
async function ServerUserList({ account, list }: { account: string; list: ProfileList }) {
  const page = await getUserList(account, list, null);
  return (
    <>
      {page.degraded ? <DegradedNotice area="userList" degraded={page.degraded} /> : null}
      {/* Refused: nothing was read, so no list (its empty state would claim there are none). */}
      {page.degraded === "refused" ? null : <UserList account={account} list={list} initialPage={page} />}
    </>
  );
}
