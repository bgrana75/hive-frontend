"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";

import type { ChainResult, SentTransaction } from "@/chain";
import { usePostingError } from "@/components/content/use-posting-error";
import { previewBody } from "@/domain/content/content.actions";
import { replyPermlink } from "@/domain/content/permlink";
import type { Session } from "@/domain/session/session";
import { submitPostingAction } from "@/domain/signing/posting.chain";
import { pendingSnapSummary, type SnapComposeTarget, type SnapSummary } from "@/domain/snap/snap";

/**
 * The timeline's writing state, shared by the composer (top of the timeline, or the phone sheet)
 * and the timeline: the viewer's new snaps, shown at the top at once ("Posting…", then "Posted")
 * until the timeline's own pages contain them (the light ingest pass mirrors a snap within ~30 s),
 * and removed again if the chain refused (the composer gets its text back).
 */

type Sender = Pick<Session, "account" | "signing">;

export interface PendingSnap {
  snap: SnapSummary;
  /** The text as written, shown until the rendered preview arrives. */
  text: string;
  status: "posting" | "posted";
}

interface SnapCompose {
  /** Where a new snap goes; null when it could not be read (posting is off), undefined while it loads. */
  target: SnapComposeTarget | null | undefined;
  pending: readonly PendingSnap[];
  post: (sender: Sender, body: string) => Promise<ChainResult<SentTransaction>>;
}

const SnapComposeContext = createContext<SnapCompose | null>(null);

export type SnapComposeDeps = {
  send?: typeof submitPostingAction;
  render?: (body: string) => Promise<string | null>;
  now?: () => number;
};

const renderBody = async (body: string) => {
  const result = await previewBody(body);
  return result.success && result.data ? result.data.html : null;
};

/** The target as the page passes it: known, or a promise the server streams (so the timeline never waits for it). */
type TargetInput = SnapComposeTarget | null | undefined | PromiseLike<SnapComposeTarget | null>;

const isPromiseLike = (value: TargetInput): value is PromiseLike<SnapComposeTarget | null> =>
  typeof value === "object" && value !== null && "then" in value && typeof value.then === "function";

/** The target once known: undefined while a streamed one is still on its way. */
function useTarget(input: TargetInput): SnapComposeTarget | null | undefined {
  const [settled, setSettled] = useState<{ from: TargetInput; target: SnapComposeTarget | null } | null>(null);
  useEffect(() => {
    if (!isPromiseLike(input)) return;
    let live = true;
    input.then(
      (target) => live && setSettled({ from: input, target }),
      () => live && setSettled({ from: input, target: null }),
    );
    return () => {
      live = false;
    };
  }, [input]);
  if (!isPromiseLike(input)) return input;
  return settled?.from === input ? settled.target : undefined;
}

export function SnapComposeProvider({
  target: targetInput,
  children,
  deps = {},
}: {
  target: TargetInput;
  children: ReactNode;
  deps?: SnapComposeDeps;
}) {
  const target = useTarget(targetInput);
  const send = deps.send ?? submitPostingAction;
  const render = deps.render ?? renderBody;
  const now = deps.now ?? Date.now;
  const showError = usePostingError();
  const [pending, setPending] = useState<readonly PendingSnap[]>([]);
  const latest = useRef(pending);

  const update = (change: (current: readonly PendingSnap[]) => readonly PendingSnap[]) => {
    latest.current = change(latest.current);
    setPending(latest.current);
  };
  const patch = (id: number, change: (entry: PendingSnap) => PendingSnap) =>
    update((current) => current.map((entry) => (entry.snap.id === id ? change(entry) : entry)));

  const value: SnapCompose = {
    target,
    pending,
    async post(sender, body) {
      if (!target) return { ok: false, error: "failed" };
      const at = new Date(now());
      const permlink = replyPermlink(target.container, at);
      const snap = pendingSnapSummary({ author: sender.account, permlink, container: target.container, bodyHtml: "" }, at);
      update((current) => [{ snap, text: body, status: "posting" }, ...current]);
      void render(body).then((html) => html !== null && patch(snap.id, (entry) => ({ ...entry, snap: { ...entry.snap, bodyHtml: html } })));
      const result = await send(
        { account: sender.account, signing: sender.signing },
        "snap",
        { container: target.container, containerPermlink: target.permlink, permlink, body },
      );
      if (result.ok) patch(snap.id, (entry) => ({ ...entry, status: "posted" }));
      else {
        update((current) => current.filter((entry) => entry.snap.id !== snap.id));
        showError(result.error, "snap");
      }
      return result;
    },
  };
  return <SnapComposeContext value={value}>{children}</SnapComposeContext>;
}

export function useSnapCompose(): SnapCompose | null {
  return useContext(SnapComposeContext);
}
