import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { JoinedIcon, LinkIcon, LocationIcon } from "@/components/ui/icons";
import { Skeleton } from "@/components/ui/skeleton";
import { routes } from "@/config/routes";
import type { UserProfile } from "@/domain/user/user";

import { ProfileCover } from "./profile-cover";
import { ProfileOwnerAction } from "./profile-owner-action";
import { UserAvatar } from "./user-avatar";

/** The cover band, edge to edge in the unpadded card (square corners on phones, as Card `flushOnPhone`). */
const COVER_FRAME = "relative h-28 rounded-t-xl bg-accent max-sm:rounded-none sm:h-40";
/** The text under the cover: the card's own padding (12px on phones, 24px from `sm`), which `padding="none"` leaves out. */
const BODY = "flex flex-col gap-3 px-3 pb-3 sm:px-6 sm:pb-4";
/** The tab row on the card's bottom edge, after a hairline; its side padding lines the first label up with the text above. */
const TAB_ROW = "border-t border-border px-1 sm:px-3";

/**
 * The profile's card: the header (`children`) and, as its bottom row, the profile's tabs (`tabs`,
 * the page's primary navigation), so they read as one block. The layout streams each part in on
 * its own (the header waits for the profile, the tabs only for the address).
 */
export function ProfileCard({ tabs, children }: { tabs?: ReactNode; children: ReactNode }) {
  return (
    <Card as="section" padding="none" flushOnPhone aria-labelledby="profile-name" data-slot="profile-header">
      {children}
      {tabs ? <div className={TAB_ROW}>{tabs}</div> : null}
    </Card>
  );
}

/** A whole header card from a known profile (`/dev/ui`, previews): ProfileCard + ProfileHeaderContent. */
export function ProfileHeader({ profile, tabs }: { profile: UserProfile; tabs?: ReactNode }) {
  return (
    <ProfileCard tabs={tabs}>
      <ProfileHeaderContent profile={profile} />
    </ProfileCard>
  );
}

/**
 * The top of a profile (Reddit / X style): the cover picture (through the image proxy; a plain band
 * when the profile has none), the large avatar over its edge, Follow (or "Edit profile" on your own
 * profile), the display name as the page's h1, @name and reputation, the about line, location,
 * website (nofollow) and joined date, and the followers / following counts linking to their
 * lists. (No posts count: hivemind's counts comments too.) Public and cacheable: only the button knows the viewer.
 */
export function ProfileHeaderContent({ profile }: { profile: UserProfile }) {
  const t = useTranslations("Profile");
  const format = useFormatter();
  return (
    <>
      <div className={COVER_FRAME}>
        {profile.coverUrl ? <ProfileCover src={profile.coverUrl} /> : null}
      </div>
      <div className={BODY}>
        <div className="flex items-end justify-between gap-3">
          <div className="-mt-11 rounded-full border-4 border-card bg-card">
            <UserAvatar user={profile} size="2xl" decorative />
          </div>
          <ProfileOwnerAction account={profile.name} />
        </div>
        <div className="flex flex-col gap-0.5">
          <h1 id="profile-name" className="text-[22px] leading-tight font-bold [overflow-wrap:anywhere] sm:text-[26px]">
            {profile.displayName}
          </h1>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted-foreground">
            <span>{t("handle", { name: profile.name })}</span>
            <Badge variant="outline" aria-label={t("reputationLabel", { score: profile.reputation })}>
              {profile.reputation}
            </Badge>
          </p>
        </div>
        {profile.about ? <p className="text-sm leading-relaxed [overflow-wrap:anywhere]">{profile.about}</p> : null}
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-muted-foreground [&_svg]:size-4 [&_svg]:shrink-0">
          {profile.location ? (
            <li className="flex min-w-0 items-center gap-1.5">
              <LocationIcon aria-hidden />
              <span className="sr-only">{t("location")}</span>
              <span className="truncate">{profile.location}</span>
            </li>
          ) : null}
          {profile.website ? (
            <li className="flex min-w-0 items-center gap-1.5">
              <LinkIcon aria-hidden />
              <span className="sr-only">{t("website")}</span>
              <a
                href={profile.website.href}
                rel="nofollow ugc noopener noreferrer"
                target="_blank"
                className="focus-ring truncate rounded-sm text-foreground hover:underline"
              >
                {profile.website.label}
              </a>
            </li>
          ) : null}
          <li className="flex items-center gap-1.5">
            <JoinedIcon aria-hidden />
            {t("joined", { date: format.dateTime(new Date(profile.joinedAt), { year: "numeric", month: "long" }) })}
          </li>
        </ul>
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
          <li>
            <Link href={routes.userList(profile.name, "followers")} className="focus-ring rounded-sm hover:underline">
              {t.rich("followers", {
                count: profile.followers,
                formatted: format.number(profile.followers),
                strong: (chunks) => <strong className="font-semibold text-foreground">{chunks}</strong>,
              })}
            </Link>
          </li>
          <li>
            <Link href={routes.userList(profile.name, "following")} className="focus-ring rounded-sm hover:underline">
              {t.rich("following", {
                count: profile.following,
                formatted: format.number(profile.following),
                strong: (chunks) => <strong className="font-semibold text-foreground">{chunks}</strong>,
              })}
            </Link>
          </li>
        </ul>
      </div>
    </>
  );
}

/** A whole header card while the profile loads (`/dev/ui`): ProfileCard + ProfileHeaderContentSkeleton. */
export function ProfileHeaderSkeleton({ tabs }: { tabs?: ReactNode }) {
  return (
    <ProfileCard tabs={tabs}>
      <ProfileHeaderContentSkeleton />
    </ProfileCard>
  );
}

/** The header's content while the profile loads: the same cover band, avatar and line heights. */
export function ProfileHeaderContentSkeleton() {
  return (
    <div aria-hidden className="contents">
      <div className={COVER_FRAME} />
      <div className={BODY}>
        <div className="-mt-11 w-fit rounded-full border-4 border-card bg-card">
          <Skeleton className="size-22 rounded-full" />
        </div>
        <Skeleton className="h-7 w-1/2" />
        <Skeleton className="h-3.5 w-1/4" />
        <Skeleton className="h-3.5 w-3/4" />
        <Skeleton className="h-3.5 w-1/3" />
      </div>
    </div>
  );
}
