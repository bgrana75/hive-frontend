import { NotBuiltPage, notBuiltMetadata } from "@/components/shell/not-built";

export const generateMetadata = () => notBuiltMetadata("following");

export default function Page() {
  return <NotBuiltPage feature="following" />;
}
