import { NotBuiltPage, notBuiltMetadata } from "@/components/shell/not-built";

export const generateMetadata = () => notBuiltMetadata("post");

export default function Page() {
  return <NotBuiltPage feature="post" />;
}
