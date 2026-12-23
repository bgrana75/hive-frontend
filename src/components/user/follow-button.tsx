"use client";

import { useTranslations } from "next-intl";

import { RelationButton } from "@/components/content/relation-button";

/** Follow / Following for an account (custom_json `follow`). Hidden on the viewer's own account. */
export function FollowButton({ account, size = "sm" }: { account: string; size?: "md" | "sm" }) {
  const t = useTranslations("Sidebar");
  return <RelationButton kind="follow" target={account} offLabel={t("follow")} onLabel={t("following")} size={size} />;
}
