import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";

import { Card, CardTitle } from "@/components/ui/card";
import type { CommunitySummary } from "@/domain/community/community";

import { CommunityAvatar } from "./community-avatar";

/** The "Popular communities" sidebar box. Presentational: the page passes the list. */
export function PopularCommunities({ communities }: { communities: CommunitySummary[] }) {
  const t = useTranslations("Sidebar");
  const format = useFormatter();
  return (
    <Card as="section" aria-labelledby="popular-communities">
      <CardTitle id="popular-communities">{t("popularCommunities")}</CardTitle>
      {communities.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">{t("communitiesEmpty")}</p>
      ) : (
        <ul className="-mx-2 flex flex-col">
          {communities.map((community) => (
            <li key={community.name}>
              <Link
                href={community.url}
                className="focus-ring flex items-center gap-2.5 rounded-lg px-2 py-2 hover:bg-accent"
              >
                <CommunityAvatar community={community} size="sm" decorative />
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{community.title}</span>
                <span className="text-[13px] text-muted-foreground">
                  <span aria-hidden>{format.number(community.subscribers)}</span>
                  <span className="sr-only">{t("subscribers", { count: community.subscribers })}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
