import { NotBuiltPage, notBuiltMetadata } from "@/components/shell/not-built";

export const generateMetadata = () => notBuiltMetadata("topicNotFound");

/** A topic URL that is not a tag: the shell, a plain statement and a way back. */
export default function TopicNotFound() {
  return <NotBuiltPage feature="topicNotFound" />;
}
