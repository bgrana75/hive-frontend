"use client";

import { useTranslations } from "next-intl";

import { useRequireLogin } from "@/components/auth/use-require-login";
import { useLike } from "@/components/like/like-provider";
import { useVoteBadge } from "@/components/vote/use-vote-badge";
import { useWalletActions } from "@/components/wallet/wallet-actions-provider";
import { routes } from "@/config/routes";
import { SITE } from "@/config/site";
import type { PayoutDisplay } from "@/domain/content/content";
import { TIP_PRESETS } from "@/domain/wallet/wallet-operation";

/**
 * The actions every Hive comment (post, snap, reply) offers, wired once: the heart (a real like,
 * optimistic), the Hive vote badge (`useVoteBadge`: live state, weight control, estimate), the tip
 * (the wallet's transfer dialog, prefilled: the author, small presets, a memo pointing to the
 * content; signed in the user's own wallet), and the actions not built yet (save), which open
 * login when logged out and show the shared "coming soon" message when logged in. PostActions
 * and the comment thread both use it; a new action is wired here.
 */
export function useContentActions(target: { author: string; permlink: string }, likeCount: number, payout: PayoutDisplay) {
  const requireLogin = useRequireLogin();
  const like = useLike(target, likeCount);
  const vote = useVoteBadge(target, payout);
  const wallet = useWalletActions();
  const tip = useTranslations("Tip");
  return {
    like: {
      liked: like.liked,
      count: like.count,
      pending: like.pending,
      onToggle: requireLogin("like", (session) => like.toggle(session)),
    },
    vote,
    onTip: requireLogin("tip", () =>
      wallet.open({
        kind: "transfer",
        to: target.author,
        presets: TIP_PRESETS,
        memo: tip("memo", { url: `${SITE.url}${routes.post(target.author, target.permlink)}` }),
      }),
    ),
    onSave: requireLogin("save"),
    onReply: requireLogin("reply"),
    requireLogin,
  };
}
