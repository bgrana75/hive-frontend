import Link from "next/link";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { ChevronLeftIcon } from "@/components/ui/icons";
import { routes } from "@/config/routes";

/** Phones only: back to the Snaps timeline above a snap's page (as PostPhoneHeader for posts). */
export function SnapPhoneHeader() {
  const t = useTranslations("Snaps.detail");
  return (
    <div className="flex items-center gap-2 px-1.5 pt-1.5 sm:hidden">
      <Button variant="ghost" size="icon" label={t("back")} nativeButton={false} render={<Link href={routes.snaps()} />}>
        <ChevronLeftIcon />
      </Button>
    </div>
  );
}
