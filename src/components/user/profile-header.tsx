import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { PageTitle } from "@/components/shell/page-title";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import type { UserProfile } from "@/domain/user/user";

import { ProfileCover } from "./profile-cover";
import { ProfileFacts, ProfileFactsSkeleton } from "./profile-facts";
import { ProfileOwnerAction } from "./profile-owner-action";
import { ReputationScore } from "./reputation-score";
import { UserAvatar } from "./user-avatar";

/** The cover band, edge to edge in the unpadded card (square corners on phones, as Card `flushOnPhone`). */
const COVER_FRAME = "relative h-28 rounded-t-xl bg-accent max-sm:rounded-none sm:h-40";
/**
 * The text under the cover, 14px from the card's sides on phones and 24px from `sm`: the same left
 * edge as the first tab label below (the bar tabs' own 14px padding, plus TAB_ROW's 10px from `sm`).
 */
const BODY = "flex flex-col gap-3 px-3.5 pb-4 sm:px-6";
/**
 * The tab row on the card's bottom edge, after a hairline; its padding puts the first label on the
 * body's left edge. It clips the scrolling nav's 4px focus-ring margin, which on a phone would
 * otherwise reach past the edge-to-edge card and scroll the page sideways.
 */
const TAB_ROW = "overflow-hidden border-t border-border sm:px-2.5";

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
 * profile), the display name as the page's h1, @name with the reputation pill (KE on hover) on one
 * baseline, then the shared `ProfileFacts`: about, one meta line, one stats row. Every line starts
 * at the body's left edge. Public and cacheable: only the button knows the viewer.
 */
export function ProfileHeaderContent({ profile }: { profile: UserProfile }) {
  const t = useTranslations("Profile");
  return (
    <>
      <div className={COVER_FRAME}>
        {profile.coverUrl ? <ProfileCover src={profile.coverUrl} /> : null}
      </div>
      <div className={BODY}>
        <div className="flex items-end justify-between gap-3">
          {/* -ms-1: the picture, not its 4px card-coloured ring, starts at the text's left edge. */}
          <div className="-ms-1 -mt-11 rounded-full border-4 border-card bg-card">
            <UserAvatar user={profile} size="2xl" decorative />
          </div>
          <ProfileOwnerAction account={profile.name} />
        </div>
        <div className="flex flex-col gap-1">
          <PageTitle id="profile-name">{profile.displayName}</PageTitle>
          {/* The handle and the reputation pill share one text line, so they sit on one baseline. */}
          <p className="text-[13px] text-muted-foreground">
            {t("handle", { name: profile.name })} <ReputationScore score={profile.reputation} account={profile.name} />
          </p>
        </div>
        <ProfileFacts profile={profile} variant="header" />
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
        <div className="-ms-1 -mt-11 w-fit rounded-full border-4 border-card bg-card">
          <Skeleton className="size-22 rounded-full" />
        </div>
        <div className="flex flex-col gap-1">
          <Skeleton className="h-7 w-1/2" />
          <Skeleton className="h-3.5 w-1/4" />
        </div>
        <ProfileFactsSkeleton variant="header" />
      </div>
    </div>
  );
}
