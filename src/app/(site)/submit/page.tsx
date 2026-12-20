import { NotBuiltPage, notBuiltMetadata } from "@/components/shell/not-built";

export const generateMetadata = () => notBuiltMetadata("createPost");

export default function Page() {
  return <NotBuiltPage feature="createPost" />;
}
