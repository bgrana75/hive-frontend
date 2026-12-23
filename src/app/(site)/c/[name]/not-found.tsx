import { MissingPage, missingMetadata } from "@/components/shell/missing-page";

export const generateMetadata = () => missingMetadata("community");

/** An unknown community. */
export default function CommunityNotFound() {
  return <MissingPage kind="community" />;
}
