import { NotBuiltPage, notBuiltMetadata } from "@/components/shell/not-built";

export const generateMetadata = () => notBuiltMetadata("forYou");

export default function Page() {
  return <NotBuiltPage feature="forYou" />;
}
