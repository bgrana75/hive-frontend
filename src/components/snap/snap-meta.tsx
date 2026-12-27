import Link from "next/link";
import { useTranslations } from "next-intl";

import { RelativeTime } from "@/components/ui/relative-time";
import { UserLink } from "@/components/user/user-link";
import { showsSnapSource, type SnapSummary } from "@/domain/snap/snap";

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
 * The line at the top of a snap (docs/mockups/snaps.light.dc.html), X's one line: @author in the
 * strong style (the avatar is the row's, beside it), age (linking to the snap), and at the end, in
 * small muted text, "via" the app it was written in, except our own default container
 * (`showsSnapSource`). Never wraps. Timeline and snap page.
 */
export function SnapMeta({ snap, reference, editedAt = null, status = null }: SnapMetaProps) {
  const t = useTranslations("Snaps");
  const p = useTranslations("Post");
  return (
    <div className="flex min-w-0 items-center gap-x-1.5 text-sm whitespace-nowrap text-muted-foreground">
      <UserLink user={snap.author} variant="strong" />
      <span aria-hidden>{p("separator")}</span>
      {/* The age gives way last, on the narrowest rows, after the app line. */}
      <Link href={snap.url} className="focus-ring min-w-0 truncate rounded-sm hover:text-foreground hover:underline">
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
      {showsSnapSource(snap.source) ? (
        <span className="ml-auto min-w-0 truncate ps-2 text-[13px]" data-slot="snap-source">
          {t("via", { app: snap.source.app })}
        </span>
      ) : null}
    </div>
  );
}
