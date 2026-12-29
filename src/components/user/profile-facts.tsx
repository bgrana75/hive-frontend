import Link from "next/link";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { ExternalLink } from "@/components/ui/external-link";
import { JoinedIcon, LinkIcon, LocationIcon } from "@/components/ui/icons";
import { Skeleton } from "@/components/ui/skeleton";
import { routes } from "@/config/routes";
import type { UserProfile } from "@/domain/user/user";
import { formatAmountCompact, formatAmountWithSymbol } from "@/domain/wallet/wallet";

/**
 * Where a profile's facts are shown:
 * - `header`: the profile page's header. The about text (up to four lines), one meta line
 *   (location, website, joined), one stats row (followers and following as links to their lists,
 *   posts and comments, own Hive Power).
 * - `card`: the post page's Author card. The about text (two lines), the meta line without the
 *   website, the stats without "following" and without links.
 */
export type ProfileFactsVariant = "header" | "card";

const ABOUT_CLAMP: Readonly<Record<ProfileFactsVariant, string>> = { header: "line-clamp-4", card: "line-clamp-2" };
/** Every line of facts starts at the same left edge and wraps as a whole item (no orphaned icon or number). */
const ROW = "flex flex-wrap items-center gap-x-4 gap-y-1";

/**
 * A profile's facts, the ONE place they are written, for the profile header and the post page's
 * Author card alike: about, location, website, joined (month and year), followers, following, posts
 * and comments (hivemind's count of both), own Hive Power (compact; the exact amount and what it
 * counts in its title). Numbers are tabular and formatted in the reader's locale; a fact the profile
 * does not have is left out, never shown as zero or a dash.
 */
export function ProfileFacts({ profile, variant }: { profile: UserProfile; variant: ProfileFactsVariant }) {
  const t = useTranslations("Profile");
  const format = useFormatter();
  const locale = useLocale();
  const links = variant === "header";
  const strong = (chunks: ReactNode) => <strong className="font-semibold text-foreground tabular-nums">{chunks}</strong>;
  const count = (key: "followers" | "following" | "postCount", value: number) => t.rich(key, { count: value, formatted: format.number(value), strong });

  return (
    <div className="flex flex-col gap-2.5" data-slot="profile-facts">
      {profile.about ? <p className={`text-sm leading-relaxed [overflow-wrap:anywhere] ${ABOUT_CLAMP[variant]}`}>{profile.about}</p> : null}
      <ul className={`${ROW} text-[13px] text-muted-foreground [&_svg]:size-4 [&_svg]:shrink-0`}>
        {profile.location ? (
          <li className="flex min-w-0 items-center gap-1.5">
            <LocationIcon aria-hidden />
            <span className="sr-only">{t("location")}</span>
            <span className="truncate">{profile.location}</span>
          </li>
        ) : null}
        {links && profile.website ? (
          <li className="flex min-w-0 items-center gap-1.5">
            <LinkIcon aria-hidden />
            <span className="sr-only">{t("website")}</span>
            <ExternalLink href={profile.website.href}>{profile.website.label}</ExternalLink>
          </li>
        ) : null}
        <li className="flex items-center gap-1.5">
          <JoinedIcon aria-hidden />
          {t("joined", { date: format.dateTime(new Date(profile.joinedAt), { year: "numeric", month: "short" }) })}
        </li>
      </ul>
      <ul className={`${ROW} text-sm text-muted-foreground`} data-slot="profile-stats">
        <li>
          {links ? (
            <Link href={routes.userList(profile.name, "followers")} className="focus-ring rounded-sm hover:underline">
              {count("followers", profile.followers)}
            </Link>
          ) : (
            count("followers", profile.followers)
          )}
        </li>
        {links ? (
          <li>
            <Link href={routes.userList(profile.name, "following")} className="focus-ring rounded-sm hover:underline">
              {count("following", profile.following)}
            </Link>
          </li>
        ) : null}
        {profile.postCount !== null ? <li>{count("postCount", profile.postCount)}</li> : null}
        {profile.ownHp ? (
          <li title={t("ownHpTitle", { exact: formatAmountWithSymbol(profile.ownHp, locale) })}>
            {strong(formatAmountCompact(profile.ownHp, locale))}
          </li>
        ) : null}
      </ul>
    </div>
  );
}

/** The facts while the profile loads, in the same place: about, meta line and stats row heights. */
export function ProfileFactsSkeleton({ variant }: { variant: ProfileFactsVariant }) {
  return (
    <div aria-hidden className="flex flex-col gap-2.5">
      <Skeleton className="h-3.5 w-full" />
      {variant === "header" ? <Skeleton className="h-3.5 w-3/4" /> : null}
      <Skeleton className="h-3.5 w-1/2" />
      <Skeleton className="h-4 w-2/3" />
    </div>
  );
}
