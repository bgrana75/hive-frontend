import Link from "next/link";
import { useTranslations } from "next-intl";

import { Card } from "@/components/ui/card";
import { ForYouIcon } from "@/components/ui/icons";
import { routes } from "@/config/routes";
import type { ForYouMode } from "@/domain/feed/for-you";

/**
 * One quiet line above the For-you feed when it is not personal yet: `cold` (no signals: the feed
 * is Hot, and liking or saving posts shapes it) or `off` (personalisation is off in Settings, with
 * a link there). Nothing for a personal feed: there is no "why am I seeing this" (owner decision).
 */
export function ForYouNotice({ mode }: { mode: ForYouMode }) {
  const t = useTranslations("Feed.forYou.notice");
  if (mode === "personal") return null;
  return (
    <Card flushOnPhone data-slot="for-you-notice">
      <p className="flex items-start gap-2.5 text-sm text-muted-foreground">
        <ForYouIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
        <span>
          {t(mode)}{" "}
          {mode === "off" ? (
            <Link href={routes.settings()} className="focus-ring rounded-sm font-semibold text-foreground hover:underline">
              {t("settings")}
            </Link>
          ) : null}
        </span>
      </p>
    </Card>
  );
}
