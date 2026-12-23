import { useTranslations } from "next-intl";
import Link from "next/link";

import { Card } from "@/components/ui/card";
import { UserAvatar } from "@/components/user/user-avatar";
import type { UserRef } from "@/domain/user/user";
import type { WalletBalances } from "@/domain/wallet/wallet";

/**
 * The wallet page's own compact heading (avatar, @name, "Wallet") with the estimated account value.
 * It stands in for the profile header until the profile layout wraps this page; then only the value
 * line is needed.
 */
export function WalletHeading({ user, wallet }: { user: UserRef; wallet: WalletBalances | null }) {
  const t = useTranslations("WalletPage");
  return (
    <Card as="section" padding="lg" flushOnPhone aria-labelledby="wallet-title" data-slot="wallet-heading">
      <div className="flex items-center gap-4">
        <UserAvatar user={user} size="lg" decorative />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h1 id="wallet-title" className="text-[22px] leading-tight font-bold [overflow-wrap:anywhere]">
            {t("title")}
          </h1>
          <Link href={user.profileUrl} className="focus-ring w-fit rounded-sm text-sm text-muted-foreground hover:text-foreground hover:underline">
            {t("account", { name: user.name })}
          </Link>
        </div>
        {wallet?.estimatedValue ? (
          <div className="flex flex-col items-end text-right" data-slot="wallet-value">
            <span className="text-[13px] text-muted-foreground">{t("value.label")}</span>
            <span className="text-xl font-semibold tabular-nums">{wallet.estimatedValue}</span>
          </div>
        ) : null}
      </div>
      {wallet?.feedPrice ? <p className="text-[13px] text-muted-foreground">{t("value.hint", { price: wallet.feedPrice })}</p> : null}
    </Card>
  );
}
