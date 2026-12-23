"use client";

import { useTranslations } from "next-intl";

import { useJoinedCommunities } from "@/components/content/posting-provider";
import { Card, CardTitle } from "@/components/ui/card";
import { NavListGroup, NavListItem } from "@/components/ui/nav";
import { routes } from "@/config/routes";
import type { CommunitySummary } from "@/domain/community/community";

import { CommunityAvatar } from "./community-avatar";
import { CommunityRows } from "./community-row";

/** Joined communities the left navigation lists before "See all". */
export const NAV_JOINED_LIMIT = 8;

/**
 * "Your communities" in the left navigation (Reddit-like), for a logged-in viewer who joined some;
 * nothing otherwise (also while loading, so the navigation never jumps for logged-out readers).
 */
export function JoinedCommunitiesNav({ pathname }: { pathname: string | null }) {
  const joined = useJoinedCommunities();
  return joined ? <JoinedCommunitiesNavView communities={joined} pathname={pathname} /> : null;
}

/** The navigation group for a known list (presentational; nothing when it is empty). */
export function JoinedCommunitiesNavView({ communities: joined, pathname }: { communities: CommunitySummary[]; pathname: string | null }) {
  const t = useTranslations("Shell");
  if (joined.length === 0) return null;
  return (
    <NavListGroup heading={t("nav.yourCommunities")}>
      {joined.slice(0, NAV_JOINED_LIMIT).map((community) => (
        <NavListItem
          key={community.name}
          href={community.url}
          leading={<CommunityAvatar community={community} size="xs" decorative />}
          active={pathname === community.url}
        >
          <span className="truncate">{community.title}</span>
        </NavListItem>
      ))}
      {joined.length > NAV_JOINED_LIMIT ? (
        <NavListItem href={routes.communities()}>{t("nav.allYourCommunities", { count: joined.length })}</NavListItem>
      ) : null}
    </NavListGroup>
  );
}

/** "Your communities" at the top of the directory, for a logged-in viewer who joined some. */
export function YourCommunitiesCard() {
  const joined = useJoinedCommunities();
  return joined ? <YourCommunitiesCardView communities={joined} /> : null;
}

/** The card for a known list (presentational; nothing when it is empty). */
export function YourCommunitiesCardView({ communities: joined }: { communities: CommunitySummary[] }) {
  const t = useTranslations("Community");
  if (joined.length === 0) return null;
  return (
    <Card as="section" flushOnPhone aria-labelledby="your-communities">
      <CardTitle id="your-communities">{t("directory.yours", { count: joined.length })}</CardTitle>
      <CommunityRows communities={joined} />
    </Card>
  );
}
