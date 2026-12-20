import { NotBuiltPage, notBuiltMetadata } from "@/components/shell/not-built";

export const generateMetadata = () => notBuiltMetadata("topic");

export default function Page() {
  return <NotBuiltPage feature="topic" />;
}
