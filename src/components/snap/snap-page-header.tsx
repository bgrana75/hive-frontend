import { BackLink } from "@/components/shell/back-link";
import { routes } from "@/config/routes";

/**
 * The row above a snap (as PostPageHeader for posts): the back arrow. Without an earlier page of
 * this site to go back to, it goes to the Snaps timeline; on a reply's permalink (`rootUrl` given),
 * to the snap it belongs to.
 */
export function SnapPageHeader({ rootUrl = null }: { rootUrl?: string | null }) {
  return (
    <div className="flex items-center gap-2 px-1.5 pt-1.5 sm:-mb-1 sm:px-0 sm:pt-0">
      <BackLink parent={rootUrl ?? routes.snaps()} />
    </div>
  );
}
