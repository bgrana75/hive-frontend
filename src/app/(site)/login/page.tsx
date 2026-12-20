import { NotBuiltPage, notBuiltMetadata } from "@/components/shell/not-built";

export const generateMetadata = () => notBuiltMetadata("login");

export default function Page() {
  return <NotBuiltPage feature="login" />;
}
