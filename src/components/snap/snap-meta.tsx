import Link from "next/link";
import { useTranslations } from "next-intl";

import { Badge } from "@/components/ui/badge";
import { RelativeTime } from "@/components/ui/relative-time";
import { UserLink } from "@/components/user/user-link";
import type { SnapSummary } from "@/domain/snap/snap";

export type SnapMetaProps = {
  snap: Pick<SnapSummary, "author" | "createdAt" | "url" | "source">;
  /** ISO "now" the data was computed at: the server's reference for the time label. */
  reference: string;
  /** ISO time of the last edit, when the snap shows "edited". */
  editedAt?: string | null;
  /** What follows the time: "Posting…" / "Posted" for the viewer's own new snap. */
  status?: string | null;
};

/**
 * The line at the top of a snap (docs/mockups/snaps.light.dc.html), author first like PostMeta:
 * @author in the strong style (the avatar is the card's, large, beside it), age (linking to the
 * snap), and the "via" badge of the app it was written in. Timeline and snap page.
 */
export function SnapMeta({ snap, reference, editedAt = null, status = null }: SnapMetaProps) {
  const t = useTranslations("Snaps");
  const p = useTranslations("Post");
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 text-sm text-muted-foreground">
      <UserLink user={snap.author} variant="strong" />
      <span aria-hidden>{p("separator")}</span>
      <Link href={snap.url} className="focus-ring rounded-sm hover:text-foreground hover:underline">
        <RelativeTime date={snap.createdAt} reference={reference} />
      </Link>
      {editedAt ? (
        <>
          <span aria-hidden>{p("separator")}</span>
          <span>{p("edited")}</span>
        </>
      ) : null}
      {status ? (
        <>
          <span aria-hidden>{p("separator")}</span>
          <span role="status">{status}</span>
        </>
      ) : null}
      <span className="ml-auto">
        <Badge>{t("via", { app: snap.source.app })}</Badge>
      </span>
    </div>
  );
}
