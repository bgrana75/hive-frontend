"use client";

import { useState } from "react";

import { useSession } from "@/components/auth/session-provider";
import { useRequireLogin } from "@/components/auth/use-require-login";
import { explainedOnce, markExplainedOnce } from "@/components/content/explained-once";
import { useFlag } from "@/components/content/posting-provider";
import { useReactionPages } from "@/components/content/use-reaction-pages";
import { contentKey } from "@/domain/content/content";
import { shownReblogCount, type Reblogger } from "@/domain/reblog/reblog";
import { loadRebloggers } from "@/domain/reblog/rebloggers.actions";
import type { Session } from "@/domain/session/session";

import { ReblogExplainer, type ReblogControlProps } from "./reblog-control";
import { RebloggersPanel } from "./rebloggers-panel";

/** localStorage key: set once the viewer has confirmed the reblog explanation. */
export const REBLOG_EXPLAINED_KEY = "reblog:explained";

/**
 * The live Reblog control for one post, wired once: the viewer's state from the page's batched
 * viewer-state request (the flag store's `reblog` kind: optimistic, rolled back on failure, sent
 * through the one posting switch), the first reblog's confirmation (once per browser; undoing
 * needs none), the count with the viewer's own change, and who reblogged behind it, loaded only
 * when opened. Logged out, a tap opens login and continues after it. Returns null on the viewer's
 * own post: reblogging one's own post is not offered (and the signer refuses it).
 */
export function useReblogControl(target: { author: string; permlink: string }, indexedCount: number | undefined): ReblogControlProps | null {
  const session = useSession();
  const requireLogin = useRequireLogin();
  const { author, permlink } = target;
  const flag = useFlag("reblog", contentKey(author, permlink));
  // What the viewer's state said before their first press here: the count's reference.
  const [baseline, setBaseline] = useState<boolean | null | undefined>(undefined);
  const [explaining, setExplaining] = useState<Session | null>(null);
  const [open, setOpen] = useState(false);
  const viewer = session?.account ?? null;
  const rebloggers = useReactionPages<Reblogger, "newest", null>(open, "newest", async (_sort, cursor) => {
    const result = await loadRebloggers({ author, permlink, cursor });
    return result.success ? { items: result.data.rebloggers, next: result.data.next, asOf: result.data.asOf, extra: null } : null;
  });
  if (viewer === author) return null;

  const send = (sender: Session) => {
    if (baseline === undefined) setBaseline(flag.known);
    void flag.toggle(sender);
  };
  const count = shownReblogCount(indexedCount ?? null, baseline === undefined ? flag.known : baseline, flag.on);
  return {
    reblogged: flag.on,
    count,
    pending: flag.pending,
    onToggle: requireLogin("reblog", (sender) => {
      if (sender.account === author) return;
      // Undoing needs no confirmation; the first reblog in this browser explains what it does.
      if (!flag.on && !explainedOnce(REBLOG_EXPLAINED_KEY)) setExplaining(sender);
      else send(sender);
    }),
    rebloggersOpen: open,
    onRebloggersOpenChange: setOpen,
    rebloggersPanel:
      count === null ? undefined : (
        <RebloggersPanel
          rebloggers={rebloggers.items}
          viewer={viewer}
          status={rebloggers.status}
          hasMore={rebloggers.hasMore}
          loadingMore={rebloggers.loadingMore}
          onMore={rebloggers.more}
          onRetry={rebloggers.retry}
          reference={rebloggers.reference}
        />
      ),
    explainer: (
      <ReblogExplainer
        open={explaining !== null}
        onOpenChange={(next) => {
          if (!next) setExplaining(null);
        }}
        onConfirm={() => {
          markExplainedOnce(REBLOG_EXPLAINED_KEY);
          const sender = explaining;
          setExplaining(null);
          if (sender) send(sender);
        }}
      />
    ),
  };
}
