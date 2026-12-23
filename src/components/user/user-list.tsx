"use client";

import { useTranslations } from "next-intl";
import { usePagedList } from "@/components/list/use-paged-list";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty";
import { LoadMore } from "@/components/ui/load-more";
import { Skeleton } from "@/components/ui/skeleton";
import type { ProfileList } from "@/domain/user/profile-tabs";
import type { UserListPage } from "@/domain/user/user";
import { loadMoreUsers } from "@/domain/user/user.actions";

import { UserRows } from "./user-row";

/**
 * A followers or following list: the first page from the server, then "Load more" through a
 * Server Action reading the same cached DAL. Someone already listed is not repeated.
 */
export function UserList({ account, list, initialPage }: { account: string; list: ProfileList; initialPage: UserListPage }) {
  const t = useTranslations("Profile");
  const { pages, loading, done, loadMore } = usePagedList({
    listKey: `users:${account}:${list}`,
    initialPage,
    nextCursor: (page) => page.nextCursor,
    load: (cursor) => loadMoreUsers(account, list, cursor),
    errorMessage: t("loadMoreError"),
  });
  const seen = new Set<string>();
  const users = pages.flatMap((page) =>
    page.users.filter((user) => {
      if (seen.has(user.name)) return false;
      seen.add(user.name);
      return true;
    }),
  );

  if (users.length === 0) {
    return (
      <div className="px-3 sm:px-0">
        <EmptyState title={t(`lists.${list}.empty.title`)} description={t(`lists.${list}.empty.description`, { name: account })} />
      </div>
    );
  }

  return (
    <Card flushOnPhone>
      <UserRows users={users} label={t(`lists.${list}.title`, { name: account })} />
      <LoadMore onLoadMore={loadMore} loading={loading} done={done} />
    </Card>
  );
}

/** A list while its first page loads. Announced once. */
export function UserListSkeleton() {
  const t = useTranslations("Profile");
  return (
    <Card flushOnPhone role="status" aria-label={t("loadingList")}>
      <ul className="flex flex-col">
        {Array.from({ length: 6 }, (_, index) => (
          <li key={index} className="flex items-center gap-3 py-3">
            <Skeleton className="size-10 rounded-full" />
            <div className="flex flex-1 flex-col gap-1.5">
              <Skeleton className="h-3.5 w-1/3" />
              <Skeleton className="h-3 w-1/2" />
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
