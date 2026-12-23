import { NotBuiltPage, notBuiltMetadata } from "@/components/shell/not-built";

export const generateMetadata = () => notBuiltMetadata("communityNotFound");

/** An unknown community: the shell, a plain statement and a way back (like an unknown post). */
export default function CommunityNotFound() {
  return <NotBuiltPage feature="communityNotFound" />;
}
