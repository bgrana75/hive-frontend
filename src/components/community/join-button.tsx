"use client";

import { useTranslations } from "next-intl";

import { RelationButton } from "@/components/content/relation-button";

/** Join / Joined for a community (custom_json `community` subscribe / unsubscribe). */
export function JoinButton({ community, variant = "secondary", size = "md" }: { community: string; variant?: "primary" | "secondary"; size?: "md" | "sm" }) {
  const t = useTranslations("Sidebar");
  return <RelationButton kind="community" target={community} offLabel={t("join")} onLabel={t("joined")} variant={variant} size={size} />;
}
