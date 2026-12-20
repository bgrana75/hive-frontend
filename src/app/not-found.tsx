import { AppShell } from "@/components/shell/app-shell";
import { NotBuiltPage, notBuiltMetadata } from "@/components/shell/not-built";

export const generateMetadata = () => notBuiltMetadata("notFound");

/** Unknown URLs get the shell and a way back, like the pages that are not built yet. */
export default function NotFound() {
  return (
    <AppShell>
      <NotBuiltPage feature="notFound" />
    </AppShell>
  );
}
