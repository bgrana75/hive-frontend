import { MissingPage, missingMetadata } from "@/components/shell/missing-page";

export const generateMetadata = () => missingMetadata("post");

/** An unknown or deleted post (or a pending one, right after its author posted it). */
export default function PostNotFound() {
  return <MissingPage kind="post" />;
}
