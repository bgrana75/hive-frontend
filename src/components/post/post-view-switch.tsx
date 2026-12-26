"use client";

import { useTranslations } from "next-intl";

import { CardViewIcon, CompactViewIcon } from "@/components/ui/icons";
import { SegmentedControl } from "@/components/ui/segmented-control";

import { POST_VIEWS, type PostView } from "./post-view";
import { usePostView, usePostViewSync } from "./use-post-view";

const VIEW_ICONS = { card: CardViewIcon, compact: CompactViewIcon } as const satisfies Record<PostView, unknown>;

/**
 * The posts feed's Card / Compact choice: a small segmented control at the end of the feed's control
 * row (`FeedTabRows`). Applies at once to every posts feed on this device and is remembered
 * (`usePostView`, post-view.ts). Nothing is pressed until the stored choice is read in the browser.
 */
export function PostViewSwitch() {
  const t = useTranslations("Feed.view");
  const { view, setView } = usePostView();
  return (
    <SegmentedControl
      label={t("label")}
      options={POST_VIEWS.map((value) => ({ value, label: t(value), icon: VIEW_ICONS[value] }))}
      value={view}
      onValueChange={setView}
    />
  );
}

/** Mounted once in the root layout (as ThemeSync). Renders nothing. */
export function PostViewSync() {
  usePostViewSync();
  return null;
}
