import Link from "next/link";
import { useTranslations } from "next-intl";

import { LoginRequiredButton } from "@/components/auth/login-required-button";
import { Card, CardTitle } from "@/components/ui/card";
import type { UserRef } from "@/domain/user/user";

import { UserAvatar } from "./user-avatar";

/** A user in a sidebar box (the post page's "Author"): avatar, @name linking to the profile, Follow. */
export function UserCard({ user, title }: { user: UserRef; title: string }) {
  const t = useTranslations("Sidebar");
  const p = useTranslations("Post");
  return (
    <Card as="section" aria-labelledby="user-card">
      <CardTitle id="user-card">{title}</CardTitle>
      <div className="flex items-center gap-3">
        <UserAvatar user={user} size="md" decorative />
        <Link href={user.profileUrl} className="focus-ring min-w-0 flex-1 truncate rounded-sm font-semibold hover:underline">
          {p("author", { name: user.name })}
        </Link>
        <LoginRequiredButton action="follow" size="sm">
          {t("follow")}
        </LoginRequiredButton>
      </div>
    </Card>
  );
}
