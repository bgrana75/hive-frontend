"use client";

import { useTranslations } from "next-intl";

import { RelationButton } from "@/components/content/relation-button";

/** Follow / Following for an account (custom_json `follow`). Hidden on the viewer's own account. */
export function FollowButton({
  account,
  size = "sm",
  variant,
}: {
  account: string;
  size?: "md" | "sm";
  /** The look while not following (the profile header uses primary); following is always secondary. */
  variant?: "primary" | "secondary";
}) {
  const t = useTranslations("Sidebar");
  return <RelationButton kind="follow" target={account} offLabel={t("follow")} onLabel={t("following")} size={size} variant={variant} />;
}
