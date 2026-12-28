"use client";

import { useSyncExternalStore } from "react";

import { deleteDraftAction } from "@/domain/draft/draft.actions";
import { isPendingPostFresh, pendingPostSchema, type PendingPost } from "@/domain/post/post-publish";

/**
 * The author's just-sent posts, per browser tab (sessionStorage), keyed by the post's URL: what the
 * post page shows until HafSQL has the post (post-publish.ts). A tiny external store, so every
 * component reading one URL updates when it is saved or cleared.
 */
const PREFIX = "pending-post:";
const listeners = new Set<() => void>();

const notify = () => {
  for (const listener of listeners) listener();
};

function readRaw(url: string): string | null {
  try {
    return window.sessionStorage.getItem(PREFIX + url);
  } catch {
    return null;
  }
}

export function savePendingPost(url: string, pending: PendingPost): void {
  try {
    window.sessionStorage.setItem(PREFIX + url, JSON.stringify(pending));
  } catch {
    // Storage blocked: the post page shows the real post once it is there, without the pending view.
  }
  notify();
}

export function clearPendingPost(url: string): void {
  try {
    window.sessionStorage.removeItem(PREFIX + url);
  } catch {
    // Nothing stored.
  }
  notify();
}

/**
 * The post at `url` is confirmed on chain: its draft, if it was written in one, is deleted (only
 * now, never at sending: a failed or lost post keeps its draft), and the pending copy is forgotten.
 */
export function settlePendingPost(url: string): void {
  const draftId = parse(readRaw(url))?.draftId;
  if (draftId) void deleteDraftAction(draftId).catch(() => null);
  clearPendingPost(url);
}

/** Parsed entries by their raw text, so the snapshot is stable between renders. */
const parsed = new Map<string, PendingPost | null>();

function parse(raw: string | null): PendingPost | null {
  if (raw === null) return null;
  if (!parsed.has(raw)) {
    let value: PendingPost | null = null;
    try {
      const result = pendingPostSchema.safeParse(JSON.parse(raw));
      value = result.success ? result.data : null;
    } catch {
      value = null;
    }
    parsed.set(raw, value);
  }
  return parsed.get(raw) ?? null;
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** The pending post at `url` while it is fresh (PENDING_POST_MAX_AGE_MS), else null. Null on the server. */
export function usePendingPost(url: string): PendingPost | null {
  return useSyncExternalStore(
    subscribe,
    () => freshOnly(parse(readRaw(url))),
    () => null,
  );
}

const freshOnly = (pending: PendingPost | null) => (pending !== null && isPendingPostFresh(pending, Date.now()) ? pending : null);
