import { NotBuiltPage, notBuiltMetadata } from "@/components/shell/not-built";

export const generateMetadata = () => notBuiltMetadata("communities");

export default function Page() {
  return <NotBuiltPage feature="communities" />;
}
