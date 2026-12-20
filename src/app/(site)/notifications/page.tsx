import { NotBuiltPage, notBuiltMetadata } from "@/components/shell/not-built";

export const generateMetadata = () => notBuiltMetadata("alerts");

export default function Page() {
  return <NotBuiltPage feature="alerts" />;
}
