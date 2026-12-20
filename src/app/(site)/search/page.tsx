import { NotBuiltPage, notBuiltMetadata } from "@/components/shell/not-built";

export const generateMetadata = () => notBuiltMetadata("search");

export default function Page() {
  return <NotBuiltPage feature="search" />;
}
