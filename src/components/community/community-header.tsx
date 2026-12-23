import { useFormatter, useTranslations } from "next-intl";

import { CreatePostButton } from "@/components/post/create-post-button";
import { Card } from "@/components/ui/card";
import type { CommunityDetail } from "@/domain/community/community";

import { CommunityAvatar } from "./community-avatar";
import { JoinButton } from "./join-button";

/**
 * The top of a community page (Reddit's community header, without a banner: Hive communities
 * rarely have one): the large picture, the title (the page's h1), the name, subscribers and active
 * authors, the one-line about, Join and "Create post" (the composer with this community chosen).
 */
export function CommunityHeader({ community }: { community: CommunityDetail }) {
  const t = useTranslations("Community");
  const format = useFormatter();
  return (
    <Card as="section" padding="lg" flushOnPhone aria-labelledby="community-title" data-slot="community-header">
      <div className="flex items-center gap-4">
        <CommunityAvatar community={community} size="xl" decorative />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h1 id="community-title" className="text-[22px] leading-tight font-bold [overflow-wrap:anywhere] sm:text-[26px]">
            {community.title}
          </h1>
          <p className="flex flex-wrap gap-x-2 text-[13px] text-muted-foreground">
            <span>{community.name}</span>
            <span aria-hidden>{t("separator")}</span>
            <span>{t("subscribers", { count: community.subscribers, formatted: format.number(community.subscribers) })}</span>
            <span aria-hidden>{t("separator")}</span>
            <span>{t("activeAuthors", { count: community.activeAuthors, formatted: format.number(community.activeAuthors) })}</span>
          </p>
        </div>
        <span className="flex gap-2 max-sm:hidden">
          <CreatePostButton community={community.name} variant="secondary" />
          <JoinButton community={community.name} variant="primary" />
        </span>
      </div>
      {community.about ? <p className="text-sm leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">{community.about}</p> : null}
      <span className="flex gap-2 sm:hidden">
        <JoinButton community={community.name} variant="primary" />
        <CreatePostButton community={community.name} variant="secondary" />
      </span>
    </Card>
  );
}
