"use client";

import { useTranslations } from "next-intl";

import { useCommentCount } from "./comment-thread-context";

/** "N comments" over a thread, counting the viewer's replies and deletions not in the tree yet. */
export function CommentHeading({ total }: { total: number }) {
  const t = useTranslations("Comments");
  return (
    <h2 id="comments-heading" className="text-base font-semibold">
      {t("heading", { count: useCommentCount(total) })}
    </h2>
  );
}
