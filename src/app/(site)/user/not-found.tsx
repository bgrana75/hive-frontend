import { NotBuiltPage, notBuiltMetadata } from "@/components/shell/not-built";

export const generateMetadata = () => notBuiltMetadata("userNotFound");

/** An unknown account (`/@nobody`): the shell, a plain statement and a way back (like an unknown community). */
export default function UserNotFound() {
  return <NotBuiltPage feature="userNotFound" />;
}
