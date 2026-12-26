import type { Metadata } from "next";

import { LegalDocument } from "@/components/legal/legal-document";
import { legalMetadata } from "@/components/legal/legal-metadata";
import { PageLayout } from "@/components/shell/page-layout";

export function generateMetadata(): Promise<Metadata> {
  return legalMetadata("privacy");
}

/** The privacy notice (text in messages `Legal.privacy`, facts in src/config/legal.ts). Fully static. */
export default function PrivacyPage() {
  return (
    <PageLayout>
      <LegalDocument document="privacy" />
    </PageLayout>
  );
}
