import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { TipIcon } from "@/components/ui/icons";

export type TipButtonProps = {
  onTip?: () => void;
  /** md: icon and label (posts, snaps). sm: label only (comments). quiet: the icon alone (the snaps' quiet row). */
  size?: "md" | "sm" | "quiet";
  /** md only: icon without the label on phones, same accessible name (the snap row, mobile-snaps mock-up). */
  iconOnlyOnPhone?: boolean;
};

/** Send the author HIVE or HBD. Always available, before and after payout. */
export function TipButton({ onTip, size = "md", iconOnlyOnPhone = false }: TipButtonProps) {
  const t = useTranslations("Tip");
  if (size === "quiet") {
    return (
      <Button variant="ghost" size="icon-quiet" label={t("label")} onClick={onTip} data-slot="tip-button">
        <TipIcon />
      </Button>
    );
  }
  if (size === "md" && iconOnlyOnPhone) {
    return (
      <>
        <span className="contents max-sm:hidden">
          <TipButton onTip={onTip} />
        </span>
        <span className="contents sm:hidden">
          <Button variant="ghost" size="icon" label={t("label")} onClick={onTip} data-slot="tip-button">
            <TipIcon />
          </Button>
        </span>
      </>
    );
  }
  return (
    <Button variant="ghost" size={size} onClick={onTip} data-slot="tip-button">
      {size === "md" ? <TipIcon aria-hidden /> : null}
      {t("label")}
    </Button>
  );
}
