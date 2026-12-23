import { PendingPostSwitch } from "@/components/post/pending-post";
import { NotBuiltNotice, notBuiltMetadata } from "@/components/shell/not-built";
import { PageLayout } from "@/components/shell/page-layout";

export const generateMetadata = () => notBuiltMetadata("postNotFound");

/**
 * An unknown or deleted post: the shell, a plain statement and a way back to the feed. Right after
 * its author posted it from this tab, the post is not on chain or in HafSQL yet: they see it as
 * pending instead (PendingPostSwitch), until the page can show it.
 */
export default function PostNotFound() {
  return (
    <PageLayout>
      <PendingPostSwitch state="missing">
        <NotBuiltNotice feature="postNotFound" />
      </PendingPostSwitch>
    </PageLayout>
  );
}
