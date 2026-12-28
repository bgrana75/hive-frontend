"use client";

import { z } from "zod";

import { draftContentSchema, type DraftContent } from "@/domain/draft/draft";

/**
 * The on-device copies of an author's drafts (localStorage), the safety net under the server's:
 * written on every change, so text survives a reload, a crash, a lost connection or an expired
 * session. One entry per draft id, plus which draft the composer is on. `savedAt` says up to which
 * edit the server has it: a copy edited after that is "unsynced" and is sent again when the
 * composer next opens. Browser only; never throws (blocked storage keeps the draft in memory).
 */

const COPY_PREFIX = "post-draft:";
const CURRENT_PREFIX = "post-draft-current:";
/** The single draft the composer kept before server drafts (useDraft's `draft:` entry): read once, then moved. */
const LEGACY_PREFIX = "draft:post:new:";
/** Device copies untouched this long are dropped when read (the server keeps its own). */
const COPY_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export interface DeviceCopy {
  id: string;
  content: DraftContent;
  /** When the author last changed it (ms since the epoch). */
  editedAt: number;
  /** The `editedAt` the server last confirmed, or null when it never had this draft. */
  savedAt: number | null;
}

const copySchema = z.object({ id: z.string(), content: draftContentSchema, editedAt: z.number(), savedAt: z.number().nullable() });

const copyKey = (account: string, id: string) => `${COPY_PREFIX}${account}:${id}`;

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function parseCopy(raw: string | null, now: number): DeviceCopy | null {
  if (!raw) return null;
  try {
    const parsed = copySchema.safeParse(JSON.parse(raw));
    return parsed.success && now - parsed.data.editedAt <= COPY_MAX_AGE_MS ? parsed.data : null;
  } catch {
    return null;
  }
}

export const isUnsynced = (copy: DeviceCopy) => copy.savedAt === null || copy.savedAt < copy.editedAt;

export function readDeviceCopy(account: string, id: string, now = Date.now()): DeviceCopy | null {
  return parseCopy(storage()?.getItem(copyKey(account, id)) ?? null, now);
}

export function writeDeviceCopy(account: string, copy: DeviceCopy): void {
  try {
    storage()?.setItem(copyKey(account, copy.id), JSON.stringify(copy));
  } catch {
    // Storage full or blocked: the draft lives in memory (and on the server once saved).
  }
}

export function removeDeviceCopy(account: string, id: string): void {
  try {
    storage()?.removeItem(copyKey(account, id));
  } catch {
    // Nothing stored.
  }
}

/** The draft the composer is on for this account, or null. */
export function currentDraftId(account: string): string | null {
  try {
    return storage()?.getItem(CURRENT_PREFIX + account) ?? null;
  } catch {
    return null;
  }
}

export function setCurrentDraftId(account: string, id: string | null): void {
  try {
    if (id === null) storage()?.removeItem(CURRENT_PREFIX + account);
    else storage()?.setItem(CURRENT_PREFIX + account, id);
  } catch {
    // Blocked: the next visit starts from the server's drafts list.
  }
}

/** The account's device copies the server does not have yet (to send when the composer opens). */
export function unsyncedDeviceCopies(account: string, now = Date.now()): DeviceCopy[] {
  const store = storage();
  if (!store) return [];
  const prefix = `${COPY_PREFIX}${account}:`;
  const copies: DeviceCopy[] = [];
  for (let index = 0; index < store.length; index++) {
    const key = store.key(index);
    if (!key?.startsWith(prefix)) continue;
    const copy = parseCopy(store.getItem(key), now);
    if (copy && isUnsynced(copy)) copies.push(copy);
  }
  return copies;
}

const legacySchema = z.object({ body: z.string(), at: z.number() });

/**
 * The draft the composer kept on this device before server drafts existed (`useDraft`'s entry for
 * a new post), as content, removing it: the caller gives it an id and keeps it as a device copy.
 */
export function takeLegacyDraft(account: string): { content: DraftContent; editedAt: number } | null {
  const store = storage();
  if (!store) return null;
  try {
    const raw = store.getItem(LEGACY_PREFIX + account);
    if (!raw) return null;
    store.removeItem(LEGACY_PREFIX + account);
    const outer = legacySchema.safeParse(JSON.parse(raw));
    if (!outer.success) return null;
    const inner = draftContentSchema
      .extend({ cover: draftContentSchema.shape.cover.default(null), showOnBlog: draftContentSchema.shape.showOnBlog.default(true) })
      .safeParse(JSON.parse(outer.data.body));
    return inner.success ? { content: inner.data, editedAt: outer.data.at } : null;
  } catch {
    return null;
  }
}
