"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";

import { useSession } from "@/components/auth/session-provider";
import { Button } from "@/components/ui/button";
import { EditIcon } from "@/components/ui/icons";
import { routes } from "@/config/routes";

import { FollowButton } from "./follow-button";

/**
 * The profile header's button, decided in the browser so the header stays cacheable: "Edit
 * profile" (to Settings; editing the profile itself is not built) on your own profile, Follow /
 * Following (pressed state from the page's viewer state) on anyone else's. Nothing while the
 * session streams in, so the button never flips from one to the other.
 */
export function ProfileOwnerAction({ account }: { account: string }) {
  const session = useSession();
  if (session === undefined) return <span className="h-10" aria-hidden />;
  return session?.account === account ? <EditProfileButton /> : <FollowButton account={account} size="md" variant="primary" />;
}

/** "Edit profile" on your own profile: opens Settings (editing the profile metadata itself is not built). */
export function EditProfileButton() {
  const t = useTranslations("Profile");
  return (
    <Button variant="secondary" nativeButton={false} render={<Link href={routes.settings()} />}>
      <EditIcon aria-hidden />
      {t("editProfile")}
    </Button>
  );
}
