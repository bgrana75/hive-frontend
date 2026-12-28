import Link from "next/link";
import { useTranslations } from "next-intl";

import type { UserRef } from "@/domain/user/user";

import { ReputationScore } from "./reputation-score";
import { UserAvatar } from "./user-avatar";

/**
 * "@name", linking to the profile. The one way a user's name is shown as a link.
 * - `plain` (default): the name in the surrounding text style (comment headers).
 * - `byline`: the small avatar and the name in the strong style, never shrinking: who wrote a
 *   post, leading its meta line (PostMeta). `avatarNeedsRoom`: inside a container (PostMeta's
 *   line) narrower than 15rem, a compact row beside its thumbnail on a small phone, the avatar
 *   steps aside so the name fits (the reputation already under 18rem).
 * - `strong`: the byline's strong name without the avatar, for a layout that already shows the
 *   avatar large beside the text (SnapMeta).
 *
 * The link is inline text, so its baseline is the name's and it lines up with the words around it
 * (`META_LINE`); the byline's avatar is an inline box centred on the text (`align-middle`). Never an
 * inline-flex box led by the avatar: such a box takes the avatar's bottom edge as its baseline, which
 * lifted the name above the age beside it (2026-12-28).
 *
 * `reputation`: the account's score follows the link, outside it ("@name 72"): post bylines.
 */
export function UserLink({
  user,
  variant = "plain",
  avatarNeedsRoom = false,
  reputation,
}: {
  user: UserRef;
  variant?: "plain" | "byline" | "strong";
  avatarNeedsRoom?: boolean;
  /** The account's reputation score, shown after the link as a small muted number (`ReputationScore`); left out when unknown. */
  reputation?: number;
}) {
  const t = useTranslations("Post");
  const link =
    variant === "plain" ? (
      <Link href={user.profileUrl} className="focus-ring rounded-sm hover:text-foreground hover:underline">
        {t("author", { name: user.name })}
      </Link>
    ) : (
      <Link href={user.profileUrl} className="focus-ring shrink-0 rounded-sm font-semibold text-foreground hover:underline">
        {variant === "byline" ? (
          <span className={`me-2 align-middle ${avatarNeedsRoom ? "hidden @min-[15rem]:inline-flex" : "inline-flex"}`}>
            <UserAvatar user={user} size="xs" decorative />
          </span>
        ) : null}
        {t("author", { name: user.name })}
      </Link>
    );
  if (reputation === undefined) return link;
  // With `avatarNeedsRoom`, the score steps aside on a line under 18rem (a compact row beside its
  // thumbnail on a phone; measured: a 16-letter name, the pill and "hace 1 sem" need about 17rem).
  return (
    <>
      {link}
      <span className={avatarNeedsRoom ? "hidden @min-[18rem]:inline" : undefined}>
        {" "}
        <ReputationScore score={reputation} account={user.name} />
      </span>
    </>
  );
}
