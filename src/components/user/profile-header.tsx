import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";

import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { JoinedIcon, LinkIcon, LocationIcon } from "@/components/ui/icons";
import { Skeleton } from "@/components/ui/skeleton";
import { routes } from "@/config/routes";
import type { UserProfile } from "@/domain/user/user";

import { ProfileCover } from "./profile-cover";
import { ProfileOwnerAction } from "./profile-owner-action";
import { UserAvatar } from "./user-avatar";

/** Bleeds the cover to the card's edges on phones, where the card itself has 12px padding (Card `flushOnPhone`). */
const COVER_FRAME = "relative h-28 rounded-t-xl bg-accent max-sm:-mx-3 max-sm:-mt-3 max-sm:rounded-none sm:h-40";

/**
 * The top of a profile (Reddit / X style): the cover picture (through the image proxy; a plain band
 * when the profile has none), the large avatar over its edge, Follow (or "Edit profile" on your own
 * profile), the display name as the page's h1, @name and reputation, the about line, location,
 * website (nofollow) and joined date, and the followers / following / posts counts, the first two
 * linking to their lists. Public and cacheable: only the button knows the viewer.
 */
export function ProfileHeader({ profile }: { profile: UserProfile }) {
  const t = useTranslations("Profile");
  const format = useFormatter();
  return (
    <Card as="section" padding="none" flushOnPhone aria-labelledby="profile-name" data-slot="profile-header">
      <div className={COVER_FRAME}>
        {profile.coverUrl ? <ProfileCover src={profile.coverUrl} /> : null}
      </div>
      <div className="flex flex-col gap-3 sm:px-6 sm:pb-5.5">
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
          {profile.postCount !== null ? (
            <li>
              {t.rich("posts", {
                count: profile.postCount,
                formatted: format.number(profile.postCount),
                strong: (chunks) => <strong className="font-semibold text-foreground">{chunks}</strong>,
              })}
            </li>
          ) : null}
        </ul>
      </div>
    </Card>
  );
}

/** The header while the profile loads: the same frame, cover band, avatar and line heights. */
export function ProfileHeaderSkeleton() {
  return (
    <Card padding="none" flushOnPhone aria-hidden data-slot="profile-header">
      <div className={COVER_FRAME} />
      <div className="flex flex-col gap-3 sm:px-6 sm:pb-5.5">
        <div className="-mt-11 w-fit rounded-full border-4 border-card bg-card">
          <Skeleton className="size-22 rounded-full" />
        </div>
        <Skeleton className="h-7 w-1/2" />
        <Skeleton className="h-3.5 w-1/4" />
        <Skeleton className="h-3.5 w-3/4" />
        <Skeleton className="h-3.5 w-1/3" />
      </div>
    </Card>
  );
}
