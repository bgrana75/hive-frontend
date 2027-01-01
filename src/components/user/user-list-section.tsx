import { getTranslations } from "next-intl/server";

import { DegradedNotice } from "@/components/shell/degraded-notice";
import type { ProfileList } from "@/domain/user/profile-tabs";
import { getUserList } from "@/domain/user/user.data";

import { UserList } from "./user-list";

/** A profile's followers or following tab body: its heading, the first page, and the notice when the page is degraded. */
export async function UserListSection({ account, list }: { account: string; list: ProfileList }) {
  const [t, page] = await Promise.all([getTranslations("Profile"), getUserList(account, list, null)]);
  return (
    <>
      <h2 className="px-3 text-base font-semibold sm:px-0">{t(`lists.${list}.title`, { name: account })}</h2>
      {page.degraded ? <DegradedNotice area="userList" degraded={page.degraded} /> : null}
      {/* Refused: nothing was read, so no list (its empty state would claim there are none). */}
      {page.degraded === "refused" ? null : <UserList account={account} list={list} initialPage={page} />}
    </>
  );
}
