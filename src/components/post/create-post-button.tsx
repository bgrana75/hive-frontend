import Link from "next/link";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { PlusIcon } from "@/components/ui/icons";
import { routes } from "@/config/routes";

/**
 * "Create post": a link to the composer, with a community preselected when given (the community
 * page's header). The top bar (brand: the app's one call to create) and the community header
 * (secondary) use it; the phone tab bar has its own tab.
 */
export function CreatePostButton({ community, variant = "brand" }: { community?: string; variant?: "brand" | "secondary" }) {
  const t = useTranslations("Shell");
  return (
    <Button variant={variant} nativeButton={false} render={<Link href={routes.createPost({ community })} />}>
      <PlusIcon aria-hidden />
      {t("createPost")}
    </Button>
  );
}
