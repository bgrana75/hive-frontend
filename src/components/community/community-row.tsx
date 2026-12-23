import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";

import { Badge } from "@/components/ui/badge";
import type { AccountCommunity, CommunityDetail, CommunitySummary } from "@/domain/community/community";

import { CommunityAvatar } from "./community-avatar";
import { JoinButton } from "./join-button";

/**
 * A community in a list (the directory, "Your communities"): picture, title linking to its page,
 * subscribers (and active authors and the about line when known), the account's team role when
 * the list is someone's (a profile's Communities tab), and Join.
 */
export function CommunityRow({ community }: { community: CommunitySummary | CommunityDetail | AccountCommunity }) {
  const t = useTranslations("Community");
  const format = useFormatter();
  const detail = "about" in community ? community : null;
  return (
    <li className="flex min-w-0 items-center gap-3 py-3 first:pt-0 last:pb-0">
      <CommunityAvatar community={community} size="md" decorative />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex min-w-0 items-center gap-2">
          <Link href={community.url} className="focus-ring min-w-0 truncate rounded-sm text-sm font-semibold hover:underline">
            {community.title}
          </Link>
          {"role" in community && community.role ? <Badge variant="outline">{t(`team.roles.${community.role}`)}</Badge> : null}
        </span>
        <p className="truncate text-xs text-muted-foreground">
          {t("subscribers", { count: community.subscribers, formatted: format.number(community.subscribers) })}
          {detail && detail.activeAuthors > 0 ? (
            <>
              {` ${t("separator")} `}
              {t("activeAuthors", { count: detail.activeAuthors, formatted: format.number(detail.activeAuthors) })}
            </>
          ) : null}
        </p>
        {detail?.about ? <p className="line-clamp-1 text-[13px] text-muted-foreground [overflow-wrap:anywhere]">{detail.about}</p> : null}
      </div>
      <JoinButton community={community.name} size="sm" />
    </li>
  );
}

/** Rows of communities, divided by hairlines. */
export function CommunityRows({
  communities,
  label,
}: {
  communities: (CommunitySummary | CommunityDetail | AccountCommunity)[];
  label?: string;
}) {
  return (
    <ul aria-label={label} className="flex flex-col divide-y divide-border">
      {communities.map((community) => (
        <CommunityRow key={community.name} community={community} />
      ))}
    </ul>
  );
}
