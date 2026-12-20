import { NotBuiltPage, notBuiltMetadata } from "@/components/shell/not-built";

export const generateMetadata = () => notBuiltMetadata("postNotFound");

/** An unknown or deleted post: the shell, a plain statement and a way back to the feed. */
export default function PostNotFound() {
  return <NotBuiltPage feature="postNotFound" />;
}
