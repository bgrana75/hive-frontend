import type { Metadata } from "next";

import { LegalDocument } from "@/components/legal/legal-document";
import { legalMetadata } from "@/components/legal/legal-metadata";
import { PageLayout } from "@/components/shell/page-layout";

export function generateMetadata(): Promise<Metadata> {
  return legalMetadata("terms");
}

/** The terms of use (text in messages `Legal.terms`, facts in src/config/legal.ts). Fully static. */
export default function TermsPage() {
  return (
    <PageLayout>
      <LegalDocument document="terms" />
    </PageLayout>
  );
}
