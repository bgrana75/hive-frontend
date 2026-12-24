"use client";

import { useTranslations } from "next-intl";
import { useOptimistic } from "react";

import { CommunityPicker, type CommunitySuggestion } from "@/components/community/community-picker";
import { useJoinedCommunities } from "@/components/content/posting-provider";
import { useNavigate } from "@/components/shell/use-navigate";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SNAP_CONTAINER_CONFIG } from "@/config/snaps";
import type { CommunityRef } from "@/domain/community/community";
import { snapTimelineUrl, type SnapCommunity, type SnapFilter } from "@/domain/snap/snap";

/** The app filter's value for "All apps" (Base UI wants a string for every option). */
const ALL = "";

export type SnapFiltersProps = {
  filter: SnapFilter;
  /** The filtered community, with its title (null when the filter has none). */
  community: CommunityRef | null;
  /** Communities with snaps in the mirror, most first (`getSnapCommunities`). */
  withSnaps: readonly SnapCommunity[];
};

/**
 * The timeline's filters: the app (one choice per SNAP_CONTAINER_CONFIG entry, or All apps) and
 * the community (the shared CommunityPicker: All communities, then the viewer's joined
 * communities, then those with snaps lately; typing searches every community). Each change is a
 * new URL (`snapTimelineUrl`), so filters are shareable and the back button undoes them; the
 * controls show the choice at once (`useOptimistic`) while the timeline swaps to its skeleton.
 */
export function SnapFilters({ filter, community, withSnaps }: SnapFiltersProps) {
  const t = useTranslations("Snaps.filters");
  const { navigate, pending } = useNavigate();
  const joined = useJoinedCommunities();
  const [shown, setShown] = useOptimistic({ filter, community });

  const go = (next: SnapFilter, nextCommunity: CommunityRef | null = shown.community) =>
    navigate(snapTimelineUrl(next), { scroll: false, optimistic: () => setShown({ filter: next, community: nextCommunity }) });

  const counts = new Map(withSnaps.map(({ community: ref, snaps }) => [ref.name, snaps]));
  const detailOf = (name: string, fallback: string) => {
    const snaps = counts.get(name);
    return snaps === undefined ? fallback : t("snapCount", { count: snaps });
  };
  const suggestions: CommunitySuggestion[] = [
    ...(joined ?? []).map((ref) => ({ ...ref, detail: detailOf(ref.name, t("joined")) })),
    ...withSnaps.map(({ community: ref, snaps }) => ({ ...ref, detail: t("snapCount", { count: snaps }) })),
  ].filter((item, index, all) => all.findIndex((other) => other.name === item.name) === index);

  const apps = [{ value: ALL, label: t("allApps") }, ...SNAP_CONTAINER_CONFIG.map(({ account, app }) => ({ value: account, label: app }))];

  return (
    <div role="group" aria-label={t("label")} aria-busy={pending} className="flex flex-wrap items-center gap-2 max-sm:w-full">
      <Select
        items={apps}
        value={shown.filter.container ?? ALL}
        onValueChange={(value) => go({ ...shown.filter, container: typeof value === "string" && value !== ALL ? value : null })}
      >
        <SelectTrigger aria-label={t("app")} className="w-36 shrink-0">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {apps.map(({ value, label }) => (
            <SelectItem key={value || "all"} value={value}>
              {label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <div className="w-60 max-sm:min-w-0 max-sm:flex-1">
        <CommunityPicker
          all={{ label: t("allCommunities"), detail: t("allCommunitiesDetail") }}
          suggestions={suggestions}
          value={shown.community}
          onChange={(next) => go({ ...shown.filter, community: next?.name ?? null }, next)}
          aria-label={t("community")}
        />
      </div>
    </div>
  );
}
