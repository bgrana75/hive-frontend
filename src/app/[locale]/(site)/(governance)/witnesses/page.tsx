import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { WitnessList, WitnessListSkeleton } from "@/components/governance/witness-list";
import { WitnessViewerCard } from "@/components/governance/witness-viewer-card";
import { seoAlternates } from "@/components/seo/seo-metadata";
import { UnavailableState } from "@/components/shell/unavailable-state";
import { ErrorBoundary } from "@/components/ui/error-state";
import { routes } from "@/config/routes";
import { getWitnessPage } from "@/domain/governance/governance.data";

/** Governance → Witnesses: the viewer's votes or proxy, then the witnesses by votes (cached, public). */
export default async function WitnessesPage() {
  const t = await getTranslations("Governance.witnesses");
  return (
    <>
      <WitnessViewerCard />
      <ErrorBoundary title={t("error.title")} description={t("error.description")}>
        <Suspense fallback={<WitnessListSkeleton />}>
          <Witnesses />
        </Suspense>
      </ErrorBoundary>
    </>
  );
}

async function Witnesses() {
  const page = await getWitnessPage(null);
  return page ? <WitnessList initialPage={page} /> : <UnavailableState messages="Governance.witnesses" />;
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Governance.witnesses");
  return { title: t("title"), description: t("description"), alternates: await seoAlternates(routes.witnesses(), "localised") };
}
