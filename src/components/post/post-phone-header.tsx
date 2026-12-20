import Link from "next/link";
import { useTranslations } from "next-intl";

import { LoginRequiredButton } from "@/components/auth/login-required-button";
import { CommunityLink } from "@/components/community/community-link";
import { Button } from "@/components/ui/button";
import { ChevronLeftIcon } from "@/components/ui/icons";
import { routes } from "@/config/routes";
import type { CommunityRef } from "@/domain/community/community";

/**
 * Phones only (docs/mockups/mobile-post.night.dc.html): back to the feed, the post's community and
 * Join. Wider screens have the sidebar's community box instead.
 */
export function PostPhoneHeader({ community }: { community: CommunityRef | null }) {
  const t = useTranslations("Post");
  const s = useTranslations("Sidebar");
  return (
    <div className="flex items-center gap-2 px-1.5 pt-1.5 sm:hidden">
      <Button variant="ghost" size="icon" label={t("back")} nativeButton={false} render={<Link href={routes.home()} />}>
        <ChevronLeftIcon />
      </Button>
      {community ? (
        <>
          <span className="min-w-0 flex-1 text-sm">
            <CommunityLink community={community} />
          </span>
          <LoginRequiredButton action="join" size="sm">
            {s("join")}
          </LoginRequiredButton>
        </>
      ) : null}
    </div>
  );
}
