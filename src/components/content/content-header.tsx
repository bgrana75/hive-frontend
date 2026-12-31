import type { ReactNode } from "react";

/**
 * The ONE top row of a content page (the post page, the video watch page, the snap page): the meta
 * on the left, the author's own buttons (Edit, "more") on the right, all on one centre line.
 * The buttons are taller than a meta line, so they overhang it by 8px above and below instead of
 * making the row taller than other readers see it, and they sit 10px past the right edge (a ghost
 * icon button's inner space) so the "more" icon lines up with the content's edge. It is a
 * container (`content-header`): the author's Edit shows its label only where the row has room.
 */
export function ContentHeader({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return (
    <div data-slot="content-header" className="@container/content-header flex min-w-0 items-center gap-2">
      <div className="flex min-w-0 flex-1 flex-col gap-2.5">{children}</div>
      {actions ? <div className="-my-2 -me-2.5 flex shrink-0 items-center empty:hidden">{actions}</div> : null}
    </div>
  );
}
