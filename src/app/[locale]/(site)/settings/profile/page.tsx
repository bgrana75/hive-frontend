import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { PageLayout } from "@/components/shell/page-layout";
import { EmptyState } from "@/components/ui/empty";
import { ProfileEditForm } from "@/components/user/profile-edit-form";
import { ProfileEditSkeleton } from "@/components/user/profile-edit-skeleton";
import { routes } from "@/config/routes";
import { verifySession } from "@/domain/session/session.data";
import { getEditableProfile } from "@/domain/user/profile-edit.data";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("ProfileEdit");
  return { title: t("metaTitle"), robots: { index: false } };
}

/**
 * Editing the logged-in user's own profile. Login required (proxy.ts redirects optimistically; the
 * page checks again). Static shell; the form streams in with the profile fresh from the chain.
 */
export default function EditProfilePage() {
  return (
    <PageLayout>
      <Suspense fallback={<ProfileEditSkeleton />}>
        <Editor />
      </Suspense>
    </PageLayout>
  );
}

async function Editor() {
  const session = await verifySession(routes.editProfile());
  const t = await getTranslations("ProfileEdit");
  const profile = await getEditableProfile(session.account).catch(() => undefined);
  if (profile === undefined) return <EmptyState title={t("title")} description={t("error")} />;
  if (profile === null) return <EmptyState title={t("title")} description={t("notFound")} />;
  return <ProfileEditForm initial={profile} />;
}
