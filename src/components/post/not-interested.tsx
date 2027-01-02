"use client";

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { useSession } from "@/components/auth/session-provider";
import { useFlag } from "@/components/content/posting-provider";
import { toast } from "@/components/ui/toast";
import { contentKey } from "@/domain/content/content";

/**
 * "Not interested" on a post (src/domain/not-interested): the menu item's state and press, and the
 * feed's rule that hides a marked card. One flag in the posting store (`notInterested`), so the menu,
 * the card and the toast's Undo agree, and the viewer batch tells a reloaded feed which cards to hide.
 */

/**
 * The menu item for a post, or null when it is not offered: logged out (the choice is private to an
 * account) and on the viewer's own post. Marking shows a toast with Undo; either way is saved at once
 * and rolled back (with the shared error toast) when the save fails.
 */
export function useNotInterested(target: { author: string; permlink: string }): { on: boolean; onToggle: () => void } | null {
  const t = useTranslations("NotInterested");
  const session = useSession();
  const flag = useFlag("notInterested", contentKey(target.author, target.permlink));
  if (!session || session.account === target.author) return null;
  const toggle = () => void flag.toggle(session);
  return {
    on: flag.on,
    onToggle: () => {
      const marking = !flag.on;
      toggle();
      const id = `not-interested:${contentKey(target.author, target.permlink)}`;
      if (marking) toast(t("marked"), { id, action: { label: t("undo"), onClick: toggle } });
      else toast.dismiss(id);
    },
  };
}

/**
 * A feed's card, hidden once the viewer marked its post "Not interested" (at once on the press, and
 * on any later page load through the viewer batch). `keep` shows it anyway: the Not interested page,
 * where the card is how a mark is undone.
 */
export function HiddenWhenNotInterested({ target, keep = false, children }: { target: { author: string; permlink: string }; keep?: boolean; children: ReactNode }) {
  const flag = useFlag("notInterested", contentKey(target.author, target.permlink));
  return flag.on && !keep ? null : children;
}
