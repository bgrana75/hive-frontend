"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { PlusIcon } from "@/components/ui/icons";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { LG_UP_QUERY, useMediaQuery } from "@/components/ui/use-media-query";
import { routes } from "@/config/routes";

/**
 * "Create post": a link to the composer, with a community preselected when given (the community
 * page's header). The top bar (brand: the app's one call to create) and the community header
 * (secondary) use it; the phone tab bar has its own tab. `labelFromLg` (the top bar): the label
 * shows from `lg`, the plus alone below it with a tooltip naming it (the label stays for screen
 * readers), so the bar fits in every language between `md` and `lg`.
 */
export function CreatePostButton({
  community,
  variant = "brand",
  labelFromLg = false,
}: {
  community?: string;
  variant?: "brand" | "secondary";
  labelFromLg?: boolean;
}) {
  const t = useTranslations("Shell");
  const wide = useMediaQuery(LG_UP_QUERY);
  const button = (
    <Button variant={variant} nativeButton={false} render={<Link href={routes.createPost({ community })} />}>
      <PlusIcon aria-hidden />
      {labelFromLg ? <span className="max-lg:sr-only">{t("createPost")}</span> : t("createPost")}
    </Button>
  );
  if (!labelFromLg) return button;
  return (
    <Tooltip disabled={wide}>
      <TooltipTrigger render={button} />
      <TooltipContent side="bottom">{t("createPost")}</TooltipContent>
    </Tooltip>
  );
}
