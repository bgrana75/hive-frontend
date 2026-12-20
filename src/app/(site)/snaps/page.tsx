import { NotBuiltPage, notBuiltMetadata } from "@/components/shell/not-built";

export const generateMetadata = () => notBuiltMetadata("snaps");

export default function Page() {
  return <NotBuiltPage feature="snaps" />;
}
