import Link from "next/link";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty";
import { FollowingIcon } from "@/components/ui/icons";
import { routes } from "@/config/routes";
import type { FollowingEmptyReason } from "@/domain/feed/following";


const KEYS = { "logged-out": "loggedOut", "no-follows": "noFollows", "no-posts": "noPosts" } as const;

/**
 * The Following tab when it has no posts to show (`followingEmptyReason`): logged out, an
 * invitation to log in that comes back to the tab; otherwise a way to Hot.
 */
export function FollowingFeedEmpty({ reason }: { reason: FollowingEmptyReason }) {
  const t = useTranslations("Feed.following");
  const key = KEYS[reason];
  const href = reason === "logged-out" ? routes.login(routes.postsFeed("following")) : routes.postsFeed("hot");
  return (
    <EmptyState
      icon={FollowingIcon}
      title={t(`${key}.title`)}
      description={t(`${key}.description`)}
      action={
        <Button variant={reason === "logged-out" ? "primary" : "secondary"} nativeButton={false} render={<Link href={href} />}>
          {t(`${key}.action`)}
        </Button>
      }
    />
  );
}
