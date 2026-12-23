"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";

import { useSession } from "@/components/auth/session-provider";
import { Button } from "@/components/ui/button";
import { EditIcon } from "@/components/ui/icons";
import { routes } from "@/config/routes";

/**
 * The author's own actions on their post page: Edit (the composer, prefilled). Nothing for anyone
 * else. Deleting a post is not offered yet (the post DTO does not carry what the chain's rule needs).
 */
export function PostOwnerActions({ author, permlink }: { author: string; permlink: string }) {
  const t = useTranslations("PostComposer");
  const session = useSession();
  if (!session || session.account !== author) return null;
  return (
    <Button variant="ghost" size="sm" nativeButton={false} className="shrink-0" render={<Link href={routes.editPost(permlink)} />}>
      <EditIcon aria-hidden />
      {t("edit")}
    </Button>
  );
}
