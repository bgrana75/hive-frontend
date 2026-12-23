import { AppShell } from "@/components/shell/app-shell";
import { MissingPage, missingMetadata } from "@/components/shell/missing-page";

export const generateMetadata = async () => missingMetadata(null);

/**
 * A page's own notFound() in the stream, for a route without a closer not-found.tsx (200 +
 * noindex). Unknown URLs and the proxy's 404s are the global not-found page (src/app/global-not-found.tsx).
 */
export default function NotFound() {
  return (
    <AppShell>
      <MissingPage kind={null} />
    </AppShell>
  );
}
