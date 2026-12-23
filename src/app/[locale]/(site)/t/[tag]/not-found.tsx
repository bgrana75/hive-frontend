import { MissingPage, missingMetadata } from "@/components/shell/missing-page";

export const generateMetadata = () => missingMetadata("topic");

/** A topic URL that is not a tag. */
export default function TopicNotFound() {
  return <MissingPage kind="topic" />;
}
