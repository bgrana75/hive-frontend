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
 * profile). Nothing for anyone else.
 */
export function PostOwnerActions({ author, permlink }: { author: string; permlink: string }) {
  const t = useTranslations("PostComposer");
  const session = useSession();
  if (!session || session.account !== author) return null;
  return (
    <div className="flex shrink-0 items-center gap-1">
      <Button variant="ghost" size="sm" nativeButton={false} render={<Link href={routes.editPost(permlink)} />}>
        <EditIcon aria-hidden />
        {t("edit")}
      </Button>
      <ContentDeleteMenu kind="post" author={author} permlink={permlink} editHref={routes.editPost(permlink)} afterDelete={routes.user(author)} />
    </div>
  );
}
