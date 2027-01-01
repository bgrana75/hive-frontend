import { useTranslations } from "next-intl";

import { StatusNote } from "@/components/ui/status-note";

/** The views that can be degraded by the Hive API fallback, or 3Speak being down for Shorts (messages `Degraded.<area>`). */
export type DegradedArea = "comments" | "following" | "userList" | "subscriptions" | "shorts" | "archive";

/**
 * The ONE notice for a view whose data the Hive API fallback could give only in part (a DTO with
 * `degraded`, src/domain/source/source.ts): it says what is missing instead of letting a capped
 * list or an empty thread pass for the whole thing. Render it only when `degraded` is set, and pass
 * it: `"refused"` (nothing could be read now) gets the one "could not be read right now" text.
 */
export function DegradedNotice({ area, degraded = true }: { area: DegradedArea; degraded?: true | "refused" }) {
  const t = useTranslations("Degraded");
  return <StatusNote>{t(degraded === "refused" ? "refused" : area)}</StatusNote>;
}
