"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";

import { useSession } from "@/components/auth/session-provider";
import { ContentDeleteMenu } from "@/components/content/content-delete";
import { Button } from "@/components/ui/button";
import { EditIcon } from "@/components/ui/icons";
import { PHONE_QUERY, useMediaQuery } from "@/components/ui/use-media-query";
import { routes } from "@/config/routes";

/**
 * The author's own actions on their post page: Edit (the composer, prefilled), and Delete behind
 * "more" (ContentDeleteMenu: while the chain allows it, else Edit instead; afterwards their
 * profile). Nothing for anyone else. Placed in `ContentHeader`'s actions. Below `sm` (640px, the
 * same breakpoint for the button and the menu item) Edit moves into "more", first, so it shows once.
 */
export function PostOwnerActions({ author, permlink }: { author: string; permlink: string }) {
  const t = useTranslations("PostComposer");
  const session = useSession();
  // On phones Edit is the menu's first item, so the meta keeps its avatar, reputation and community.
  // A viewport query: the menu opens outside the header, where its container query cannot reach.
  const phone = useMediaQuery(PHONE_QUERY);
  if (!session || session.account !== author) return null;
  const editHref = routes.editPost(permlink);
  return (
    <div className="flex shrink-0 items-center gap-1">
      <span className="contents max-sm:hidden">
        <Button variant="ghost" size="sm" nativeButton={false} render={<Link href={editHref} />}>
          <EditIcon aria-hidden />
          {t("edit")}
        </Button>
      </span>
      <ContentDeleteMenu kind="post" author={author} permlink={permlink} editHref={editHref} editInMenu={phone} afterDelete={routes.user(author)} />
    </div>
  );
}
