import Link from "next/link";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty";
import { ForYouIcon } from "@/components/ui/icons";
import { routes } from "@/config/routes";

/** Why the For-you tab has no posts: logged out (an invitation to log in that comes back here), or nothing left to show. */
export type ForYouEmptyReason = "logged-out" | "no-posts";

const KEYS = { "logged-out": "loggedOut", "no-posts": "noPosts" } as const;

/** The For-you tab when it has no posts to show. */
export function ForYouFeedEmpty({ reason }: { reason: ForYouEmptyReason }) {
  const t = useTranslations("Feed.forYou");
  const key = KEYS[reason];
  const href = reason === "logged-out" ? routes.login(routes.postsFeed("for-you")) : routes.postsFeed("hot");
  return (
    <EmptyState
      icon={ForYouIcon}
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
