"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";

import { useSession } from "@/components/auth/session-provider";
import { ContentDeleteMenu } from "@/components/content/content-delete";
import { Button } from "@/components/ui/button";
import { EditIcon } from "@/components/ui/icons";
import { routes } from "@/config/routes";

/**
 * The author's own actions on their post page: Edit (the composer, prefilled), and Delete behind
 * "more" (ContentDeleteMenu: while the chain allows it, else Edit instead; afterwards their
 * profile). Nothing for anyone else. Placed in `ContentHeader`'s actions (its container query).
 */
export function PostOwnerActions({ author, permlink }: { author: string; permlink: string }) {
  const t = useTranslations("PostComposer");
  const session = useSession();
  if (!session || session.account !== author) return null;
  return (
    <div className="flex shrink-0 items-center gap-1">
      {/* Its label only where ContentHeader's row has room for it beside the meta; else the pencil alone, named. */}
      <span className="hidden @min-[34rem]/content-header:contents">
        <Button variant="ghost" size="sm" nativeButton={false} render={<Link href={routes.editPost(permlink)} />}>
          <EditIcon aria-hidden />
          {t("edit")}
        </Button>
      </span>
      <span className="contents @min-[34rem]/content-header:hidden">
        <Button variant="ghost" size="icon-sm" label={t("edit")} nativeButton={false} render={<Link href={routes.editPost(permlink)} />}>
          <EditIcon aria-hidden />
        </Button>
      </span>
      <ContentDeleteMenu kind="post" author={author} permlink={permlink} editHref={routes.editPost(permlink)} afterDelete={routes.user(author)} />
    </div>
  );
}
