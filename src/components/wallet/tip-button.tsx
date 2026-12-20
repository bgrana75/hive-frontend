import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { TipIcon } from "@/components/ui/icons";

export type TipButtonProps = {
  onTip?: () => void;
  /** md: icon and label (posts, snaps). sm: label only (comments). */
  size?: "md" | "sm";
};

/** Send the author HIVE or HBD. Always available, before and after payout. */
export function TipButton({ onTip, size = "md" }: TipButtonProps) {
  const t = useTranslations("Tip");
  return (
    <Button variant="ghost" size={size} onClick={onTip} data-slot="tip-button">
      {size === "md" ? <TipIcon aria-hidden /> : null}
      {t("label")}
    </Button>
  );
}
