import { useTranslations } from "next-intl";

import { ContentDeleteMenu } from "@/components/content/content-delete";
import { HiddenContent } from "@/components/content/hidden-content";
import { RenderedBody } from "@/components/content/rendered-body";
import { DoubleTapLike } from "@/components/like/double-tap-like";
import { Card } from "@/components/ui/card";
import { UserAvatar } from "@/components/user/user-avatar";
import { routes } from "@/config/routes";
import type { SnapDetail as SnapDetailDto } from "@/domain/snap/snap";

import { SnapActions } from "./snap-actions";
import { SnapMeta } from "./snap-meta";

/**
 * A snap on its own page: the timeline card's layout with the page's one h1 (visually the author
 * line stays the heading), the body (collapsed behind its notice when moderated or NSFW), and the
 * action row pointing at the replies below (`repliesId`).
 */
export function SnapDetail({ snap, repliesId }: { snap: SnapDetailDto; repliesId: string }) {
  const t = useTranslations("Snaps");
  return (
    <Card as="article" padding="lg" flushOnPhone aria-labelledby="snap-title" data-slot="snap-detail">
      <h1 id="snap-title" className="sr-only">
        {t("detail.title", { name: snap.author.name })}
      </h1>
      <div className="flex gap-3 max-sm:gap-2.5">
        <UserAvatar user={snap.author} size="lg" decorative />
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <SnapMeta snap={snap} reference={snap.asOf} editedAt={snap.editedAt} />
            </div>
            <ContentDeleteMenu kind="snap" author={snap.author.name} permlink={snap.permlink} afterDelete={routes.snaps()} />
          </div>
          <HiddenContent visibility={snap.visibility} kind="comment">
            <DoubleTapLike target={{ author: snap.author.name, permlink: snap.permlink }} count={snap.likeCount}>
              <RenderedBody html={snap.bodyHtml} variant="snap" />
            </DoubleTapLike>
          </HiddenContent>
          <div className="mt-1 border-t border-border pt-1.5">
            <SnapActions snap={snap} repliesHref={`#${repliesId}`} />
          </div>
        </div>
      </div>
    </Card>
  );
}
