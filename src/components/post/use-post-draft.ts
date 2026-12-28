"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { z } from "zod";

import { useDraft } from "@/components/content/use-draft";
import { DRAFT_SAVE_DELAY_MS, draftContentOf, isBlankDraft, reconcileDrafts, type Draft, type DraftContent } from "@/domain/draft/draft";
import { deleteDraftAction, loadDraft, loadDraftList, saveDraftAction } from "@/domain/draft/draft.actions";

import {
  currentDraftId,
  isUnsynced,
  readDeviceCopy,
  removeDeviceCopy,
  setCurrentDraftId,
  takeLegacyDraft,
  unsyncedDeviceCopies,
  writeDeviceCopy,
  type DeviceCopy,
} from "./draft-device-store";

/**
 * "Also show on my blog" starts checked when a community is chosen: a post has always been on its
 * author's blog unless they say otherwise, and Ecency writes the same reblog by default.
 */
export const SHOW_ON_BLOG_DEFAULT = true;

/** What the post composer keeps as a draft (`DraftContent`, src/domain/draft): the community is kept with its title, to show it again as chosen. */
export type PostDraft = DraftContent;

const draftSchema = z.object({
  title: z.string(),
  body: z.string(),
  tags: z.array(z.string()),
  community: z.object({ name: z.string(), title: z.string() }).nullable(),
  // Drafts saved before the cover existed have none.
  cover: z.string().nullable().default(null),
  // Drafts saved before the choice existed: the default.
  showOnBlog: z.boolean().default(SHOW_ON_BLOG_DEFAULT),
});

const isBlank = isBlankDraft;

/**
 * An EDIT's fields as one draft on the device (the shared `useDraft`, one key per edited post; kept
 * 7 days), restored on return; an edit of a published post is not a server draft. A new post uses
 * `useSyncedPostDraft`. `restored` says the fields came from a
 * draft, so the composer can offer to discard it. Mount only in the browser (it reads storage on
 * the first render). The fields live in memory; storage only mirrors them, and a draft with nothing
 * written yet (a community or the blog choice set on an empty form) is not stored, but is still the
 * form's state.
 */
export function usePostDraft(key: string, initial: PostDraft): {
  draft: PostDraft;
  update: (change: Partial<PostDraft>) => void;
  clear: () => void;
  restored: boolean;
} {
  const stored = useDraft(key, "");
  const [restored, setRestored] = useState(() => parseDraft(stored.value) !== null);
  const [draft, setDraft] = useState(() => parseDraft(stored.value) ?? initial);
  return {
    draft,
    update: (change) => {
      const next = { ...draft, ...change };
      setDraft(next);
      if (isBlank(next)) stored.clear();
      else stored.setValue(JSON.stringify(next));
    },
    clear: () => {
      stored.clear();
      setDraft(initial);
      setRestored(false);
    },
    restored,
  };
}

function parseDraft(text: string): PostDraft | null {
  if (text === "") return null;
  try {
    const parsed = draftSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/**
 * Where the auto-save stands, for the composer's quiet status line:
 * - `idle`: nothing to save yet (an empty form);
 * - `saving` / `saved`: on its way to the server, or there;
 * - `device`: the server could not take it (offline, the session ended, an error): kept on this
 *   device and sent again on the next change or visit;
 * - `full`: the account's drafts list is full (DRAFT_LIMITS): kept on this device.
 */
export type DraftSaveStatus = "idle" | "saving" | "saved" | "device" | "full";

/** The drafts' and templates' server side (the Server Actions; replaced in tests and on /dev/ui). */
export interface DraftServer {
  save: typeof saveDraftAction;
  load: typeof loadDraft;
  remove: typeof deleteDraftAction;
  list: typeof loadDraftList;
}

export const DRAFT_SERVER: DraftServer = { save: saveDraftAction, load: loadDraft, remove: deleteDraftAction, list: loadDraftList };

const newDraftId = () => crypto.randomUUID();

export interface SyncedPostDraft {
  draft: PostDraft;
  /** The draft's id (sent with the post, so its server copy is deleted once the post is on chain). */
  id: string;
  update: (change: Partial<PostDraft>) => void;
  /** After sending the post: sends the last edits to the server (its copy waits for the chain) and forgets the device copy. */
  clear: () => void;
  /** The fields came back from this device's copy of an unfinished draft. */
  restored: boolean;
  status: DraftSaveStatus;
  /** Another version of this draft (edited elsewhere) was kept as a draft of its own. */
  keptCopy: boolean;
  /** Saves now (leaving the field, hiding the page). */
  flush: () => void;
  /** Saves the current draft and starts a blank one. */
  newPost: () => void;
  /** Replaces the fields (a template, after the composer asked). */
  replace: (content: PostDraft) => void;
}

function startingCopy(account: string, initial: PostDraft, open: Draft | null): { copy: DeviceCopy; restored: boolean; fresh?: boolean } {
  const now = Date.now();
  if (open?.kind === "template") {
    // A new post from a template: not a draft until the author changes something.
    return { copy: { id: newDraftId(), content: { ...draftContentOf(open), cover: null }, editedAt: now, savedAt: now }, restored: false, fresh: true };
  }
  if (open) {
    const opened: DeviceCopy = { id: open.id, content: draftContentOf(open), editedAt: Date.parse(open.updatedAt), savedAt: Date.parse(open.updatedAt) };
    return { copy: readDeviceCopy(account, open.id) ?? opened, restored: false };
  }
  const current = currentDraftId(account);
  const device = current ? readDeviceCopy(account, current) : null;
  if (device && !isBlank(device.content)) return { copy: device, restored: true };
  const legacy = takeLegacyDraft(account);
  if (legacy && !isBlank(legacy.content)) return { copy: { id: newDraftId(), content: legacy.content, editedAt: legacy.editedAt, savedAt: null }, restored: true };
  return { copy: { id: newDraftId(), content: initial, editedAt: now, savedAt: null }, restored: false };
}

/**
 * A NEW post's fields as a draft kept on the server (src/domain/draft) with a device copy under it:
 * every change is written to the device at once and to the server about 2 s after typing stops
 * (and at once on `flush`: leaving the field, hiding the page). Opening the composer resumes the
 * draft this device was on, or `open` (a draft chosen from the drafts list; a template starts a new
 * draft with its fields, saved from the first change), reconciled with the
 * other copy by `reconcileDrafts` (the last edited wins; a different losing version is kept as a
 * draft of its own); it also sends any device copy the server never got. An empty form saves
 * nothing; emptying a saved draft deletes it. Mount only in the browser.
 */
export function useSyncedPostDraft({
  account,
  initial,
  open = null,
  server = DRAFT_SERVER,
}: {
  account: string;
  initial: PostDraft;
  open?: Draft | null;
  server?: DraftServer;
}): SyncedPostDraft {
  const [start] = useState(() => startingCopy(account, initial, open));
  const [copy, setCopy] = useState<DeviceCopy>(start.copy);
  const [restored, setRestored] = useState(start.restored);
  const [status, setStatus] = useState<DraftSaveStatus>(isBlank(start.copy.content) || start.fresh ? "idle" : isUnsynced(start.copy) ? "device" : "saved");
  const [keptCopy, setKeptCopy] = useState(false);
  const latest = useRef(copy);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlight = useRef<Promise<void> | null>(null);
  /** The post was sent: nothing more is written to this device. */
  const closed = useRef(false);
  /** Saves again later (an edit made while a save was on its way). */
  const retry = useRef<() => void>(() => undefined);

  const commit = useCallback(
    (next: DeviceCopy) => {
      latest.current = next;
      setCopy(next);
      if (isBlank(next.content)) removeDeviceCopy(account, next.id);
      else writeDeviceCopy(account, next);
    },
    [account],
  );

  /** Sends a copy to the server (the current draft, or an unsynced one from earlier). */
  const send = useCallback(
    async (target: DeviceCopy): Promise<"saved" | "device" | "full"> => {
      const result = await server.save({ ...draftContentOf(target.content), id: target.id, kind: "draft", name: null }).catch(() => null);
      if (!result?.success) return result?.error === "full" ? "full" : "device";
      return "saved";
    },
    [server],
  );

  /** Saves the draft in progress, or `previous` (the draft being left by "New post"). */
  const save = useCallback(async (previous?: DeviceCopy) => {
    if (!previous && timer.current) clearTimeout(timer.current);
    if (!previous) timer.current = null;
    await inFlight.current;
    const target = previous ?? latest.current;
    const current = () => latest.current.id === target.id;
    if (!isUnsynced(target)) return;
    if (isBlank(target.content)) {
      // An emptied draft the server had: the author removed its text, so the server copy goes too.
      if (target.savedAt !== null) await server.remove(target.id).catch(() => null);
      if (current()) setStatus("idle");
      return;
    }
    if (current()) setStatus("saving");
    const run = send(target).then((outcome) => {
      if (closed.current) return;
      if (outcome === "saved" && !current()) writeDeviceCopy(account, { ...target, savedAt: target.editedAt });
      else if (!current()) return;
      else if (outcome === "saved") {
        const synced = { ...latest.current, savedAt: target.editedAt };
        latest.current = synced;
        setCopy(synced);
        writeDeviceCopy(account, synced);
        setStatus(isUnsynced(synced) ? "saving" : "saved");
        if (isUnsynced(synced)) retry.current();
      } else setStatus(outcome);
    });
    inFlight.current = run;
    await run;
    inFlight.current = null;
  }, [account, send, server]);

  const flush = useCallback(() => void save(), [save]);

  const schedule = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(), DRAFT_SAVE_DELAY_MS);
  }, [save]);

  useEffect(() => {
    retry.current = schedule;
  }, [schedule]);

  // Opening: this is the draft in progress; send device copies the server never got; check the
  // server's copy of a resumed draft (another device may have changed it since).
  useEffect(() => {
    setCurrentDraftId(account, start.copy.id);
    let live = true;
    void (async () => {
      for (const other of unsyncedDeviceCopies(account)) {
        if (other.id === start.copy.id || isBlank(other.content)) continue;
        if ((await send(other)) === "saved") writeDeviceCopy(account, { ...other, savedAt: other.editedAt });
      }
      if (start.fresh) return;
      const result = await server.load(start.copy.id).catch(() => null);
      if (!live || !result?.success || result.data === null) {
        // A resumed copy the server never got goes now (an edit made since is on its own timer).
        if (live && isUnsynced(start.copy) && !isBlank(start.copy.content)) void save();
        return;
      }
      const remote = result.data;
      const device = latest.current;
      const outcome = reconcileDrafts({ ...device.content, editedAt: device.editedAt }, { ...draftContentOf(remote), editedAt: Date.parse(remote.updatedAt) });
      if (outcome.keep === "server") {
        commit({ id: remote.id, content: draftContentOf(remote), editedAt: Date.parse(remote.updatedAt), savedAt: Date.parse(remote.updatedAt) });
        setStatus("saved");
      } else void save();
      if (outcome.other) {
        const { editedAt } = outcome.other;
        const kept: DeviceCopy = { id: newDraftId(), content: draftContentOf(outcome.other), editedAt, savedAt: null };
        writeDeviceCopy(account, kept);
        if ((await send(kept)) === "saved") writeDeviceCopy(account, { ...kept, savedAt: editedAt });
        if (live) setKeptCopy(true);
      }
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the composer opens
  }, []);

  // Leaving or hiding the page saves at once (the device copy is already written).
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") void save();
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", flush);
      if (timer.current) clearTimeout(timer.current);
    };
  }, [save, flush]);

  const update = (change: Partial<PostDraft>) => {
    commit({ ...latest.current, content: { ...latest.current.content, ...change }, editedAt: Date.now() });
    schedule();
  };

  return {
    draft: copy.content,
    id: copy.id,
    update,
    clear: () => {
      void save();
      closed.current = true;
      removeDeviceCopy(account, latest.current.id);
      setCurrentDraftId(account, null);
      setRestored(false);
    },
    restored,
    status,
    keptCopy,
    flush,
    newPost: () => {
      if (timer.current) clearTimeout(timer.current);
      void save(latest.current);
      const fresh: DeviceCopy = { id: newDraftId(), content: { ...initial, community: null }, editedAt: Date.now(), savedAt: null };
      latest.current = fresh;
      setCopy(fresh);
      setCurrentDraftId(account, fresh.id);
      setRestored(false);
      setKeptCopy(false);
      setStatus("idle");
    },
    replace: (content) => update(content),
  };
}
