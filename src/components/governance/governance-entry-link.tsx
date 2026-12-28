import Link from "next/link";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { GovernanceIcon } from "@/components/ui/icons";
import { routes } from "@/config/routes";

/**
 * Governance's way in below `lg`, where the left navigation (Explore → Governance) is hidden and
 * the phone tab bar has no room for it: a quiet link on the Communities directory, the phone's
 * Explore page.
 */
export function GovernanceEntryLink() {
  const t = useTranslations("Shell.nav");
  return (
    <span className="lg:hidden">
      <Button size="sm" variant="secondary" nativeButton={false} render={<Link href={routes.witnesses()} />}>
        <GovernanceIcon aria-hidden />
        {t("governance")}
      </Button>
    </span>
  );
}
