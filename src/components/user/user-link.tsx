import Link from "next/link";
import { useTranslations } from "next-intl";

import type { UserRef } from "@/domain/user/user";

/** "@name", linking to the profile. The one way a user's name is shown as a link. */
export function UserLink({ user }: { user: UserRef }) {
  const t = useTranslations("Post");
  return (
    <Link href={user.profileUrl} className="focus-ring rounded-sm hover:text-foreground hover:underline">
      {t("author", { name: user.name })}
    </Link>
  );
}
