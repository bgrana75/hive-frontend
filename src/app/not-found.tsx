import { Suspense } from "react";

import { AppShell } from "@/components/shell/app-shell";
import { MissingPage, missingMetadata } from "@/components/shell/missing-page";
import { missingKindOfRequest } from "@/domain/existence/missing-request.data";

export const generateMetadata = async () => missingMetadata(await missingKindOfRequest());

/**
 * Unknown URLs get the shell and a way back, with a 404 status. The proxy also sends unknown posts,
 * accounts, communities and topics here (src/domain/existence), naming the kind in a request
 * header, so they get their own notice with a real 404.
 */
export default function NotFound() {
  return (
    <AppShell>
      <Suspense fallback={null}>
        <RequestedMissingPage />
      </Suspense>
    </AppShell>
  );
}

async function RequestedMissingPage() {
  return <MissingPage kind={await missingKindOfRequest()} />;
}
