import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";

import { LoginRequiredButton } from "@/components/auth/login-required-button";
import { Card, CardDescription } from "@/components/ui/card";
import type { CommunityDetail } from "@/domain/community/community";

import { CommunityAvatar } from "./community-avatar";

/** The community box in a post page's sidebar: title, about line, subscribers, active authors, Join. */
export function CommunityAboutCard({ community }: { community: CommunityDetail }) {
  const t = useTranslations("Sidebar");
  const format = useFormatter();
  return (
    <Card as="section" aria-labelledby="community-about">
      <Link href={community.url} className="focus-ring flex w-fit items-center gap-2.5 rounded-sm hover:underline">
        <CommunityAvatar community={community} size="md" decorative />
        <h2 id="community-about" className="text-base font-semibold">
          {community.title}
        </h2>
      </Link>
      {community.about ? <CardDescription>{community.about}</CardDescription> : null}
      <dl className="flex gap-6 py-1">
        <div className="flex flex-col-reverse">
          <dt className="text-xs text-muted-foreground">{t("subscribersShort", { count: community.subscribers })}</dt>
          <dd className="text-base font-semibold">{format.number(community.subscribers)}</dd>
        </div>
        <div className="flex flex-col-reverse">
          <dt className="text-xs text-muted-foreground">{t("activeAuthors", { count: community.activeAuthors })}</dt>
          <dd className="text-base font-semibold">{format.number(community.activeAuthors)}</dd>
        </div>
      </dl>
      <LoginRequiredButton action="join" variant="primary">
        {t("join")}
      </LoginRequiredButton>
    </Card>
  );
}
