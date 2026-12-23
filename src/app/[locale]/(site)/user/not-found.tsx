import { MissingPage, missingMetadata } from "@/components/shell/missing-page";

export const generateMetadata = () => missingMetadata("account");

/** An unknown account (`/@nobody`). */
export default function UserNotFound() {
  return <MissingPage kind="account" />;
}
