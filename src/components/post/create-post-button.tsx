import Link from "next/link";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { PlusIcon } from "@/components/ui/icons";
import { routes } from "@/config/routes";

/**
 * "Create post": a link to the composer, with a community preselected when given (the community
 * page's header). The top bar (brand: the app's one call to create) and the community header
 * (secondary) use it; the phone tab bar has its own tab. `labelFromXl` (the top bar): the label
 * shows from `xl`, the plus alone below it (the label stays for screen readers), so the bar fits in
 * every language between `md` and `xl`.
 */
export function CreatePostButton({
  community,
  variant = "brand",
  labelFromXl = false,
}: {
  community?: string;
  variant?: "brand" | "secondary";
  labelFromXl?: boolean;
}) {
  const t = useTranslations("Shell");
  return (
    <Button variant={variant} nativeButton={false} render={<Link href={routes.createPost({ community })} />}>
      <PlusIcon aria-hidden />
      {labelFromXl ? <span className="max-xl:sr-only">{t("createPost")}</span> : t("createPost")}
    </Button>
  );
}
