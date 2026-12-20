import { NotBuiltPage, notBuiltMetadata } from "@/components/shell/not-built";

export const generateMetadata = () => notBuiltMetadata("community");

export default function Page() {
  return <NotBuiltPage feature="community" />;
}
