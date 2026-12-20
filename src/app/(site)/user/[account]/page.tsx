import { NotBuiltPage, notBuiltMetadata } from "@/components/shell/not-built";

export const generateMetadata = () => notBuiltMetadata("profile");

export default function Page() {
  return <NotBuiltPage feature="profile" />;
}
