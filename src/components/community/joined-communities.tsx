"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { useJoinedCommunities } from "@/components/content/posting-provider";
import { Card, CardTitle } from "@/components/ui/card";
import { NavListButton, NavListGroup, NavListItem } from "@/components/ui/nav";
import { useStoredFlag } from "@/components/ui/use-stored-flag";
import type { CommunitySummary } from "@/domain/community/community";

import { CommunityAvatar } from "./community-avatar";
import { CommunityRows } from "./community-row";

/** Joined communities the left navigation lists before "Show all". */
export const NAV_JOINED_PREVIEW = 5;

/** Where the group's folded or open state is remembered (this device). */
export const NAV_JOINED_OPEN_KEY = "nav-your-communities-open";

/**
 * "Your communities" in the left navigation (Reddit-like), for a logged-in viewer who joined some;
 * nothing otherwise (also while loading, so the navigation never jumps for logged-out readers).
 */
export function JoinedCommunitiesNav({ pathname }: { pathname: string | null }) {
  const joined = useJoinedCommunities();
  return joined ? <JoinedCommunitiesNavView communities={joined} pathname={pathname} /> : null;
}

/**
 * The navigation group for a known list (nothing when it is empty). Its heading folds it away,
 * remembered on this device; open, it lists the first few with "Show all" for the rest in place
 * (and "Show fewer"), so the navigation and the Privacy · Terms row stay on screen.
 */
export function JoinedCommunitiesNavView({ communities: joined, pathname }: { communities: CommunitySummary[]; pathname: string | null }) {
  const t = useTranslations("Shell");
  const [open, setOpen] = useStoredFlag(NAV_JOINED_OPEN_KEY, true);
  const [all, setAll] = useState(false);
  if (joined.length === 0) return null;
  // The current community stays listed even when it is past the first few.
  const shown = all ? joined : joined.filter((community, index) => index < NAV_JOINED_PREVIEW || pathname === community.url);
  return (
    <NavListGroup heading={t("nav.yourCommunities")} collapse={{ open, onToggle: () => setOpen(!open), id: "nav-your-communities" }}>
      {shown.map((community) => (
        <NavListItem
          key={community.name}
          href={community.url}
          leading={<CommunityAvatar community={community} size="xs" decorative />}
          active={pathname === community.url}
        >
          <span className="truncate">{community.title}</span>
        </NavListItem>
      ))}
      {joined.length > NAV_JOINED_PREVIEW ? (
        <NavListButton onClick={() => setAll(!all)} expanded={all}>
          {all ? t("nav.showFewer") : t("nav.showAllCommunities", { count: joined.length })}
        </NavListButton>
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
