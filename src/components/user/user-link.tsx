import Link from "next/link";
import { useTranslations } from "next-intl";

import type { UserRef } from "@/domain/user/user";

import { UserAvatar } from "./user-avatar";

/**
 * "@name", linking to the profile. The one way a user's name is shown as a link.
 * - `plain` (default): the name in the surrounding text style (comment headers).
 * - `byline`: the small avatar and the name in the strong style, never shrinking: who wrote a
 *   post, leading its meta line (PostMeta). `avatarNeedsRoom`: inside a container (PostMeta's
 *   line) narrower than 15rem, a compact row beside its thumbnail on a small phone, the avatar
 *   steps aside so the name fits.
 * - `strong`: the byline's strong name without the avatar, for a layout that already shows the
 *   avatar large beside the text (SnapMeta).
 */
export function UserLink({
  user,
  variant = "plain",
  avatarNeedsRoom = false,
}: {
  user: UserRef;
  variant?: "plain" | "byline" | "strong";
  avatarNeedsRoom?: boolean;
}) {
  const t = useTranslations("Post");
  if (variant !== "plain") {
    return (
      <Link
        href={user.profileUrl}
        className="focus-ring inline-flex shrink-0 items-center gap-2 rounded-sm font-semibold text-foreground hover:underline"
      >
        {variant === "byline" ? (
          <span className={avatarNeedsRoom ? "hidden @min-[15rem]:contents" : "contents"}>
            <UserAvatar user={user} size="xs" decorative />
          </span>
        ) : null}
        {t("author", { name: user.name })}
      </Link>
    );
  }
  return (
    <Link href={user.profileUrl} className="focus-ring rounded-sm hover:text-foreground hover:underline">
      {t("author", { name: user.name })}
    </Link>
  );
}
