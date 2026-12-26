"use client";

import { useState } from "react";
import { z } from "zod";

import { useDraft } from "@/components/content/use-draft";

/**
 * "Also show on my blog" starts checked when a community is chosen: a post has always been on its
 * author's blog unless they say otherwise, and Ecency writes the same reblog by default.
 */
export const SHOW_ON_BLOG_DEFAULT = true;

/** What the post composer keeps as a draft. The community is kept with its title, to show it again as chosen. */
export interface PostDraft {
  title: string;
  body: string;
  tags: string[];
  community: { name: string; title: string } | null;
  /** The chosen cover picture (one of the body's images); null for the default, the first. */
  cover: string | null;
  /** "Also show on my blog" for a post into a community (a post outside communities is always on the blog). */
  showOnBlog: boolean;
}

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

const isBlank = (draft: PostDraft) => draft.title.trim() === "" && draft.body.trim() === "" && draft.tags.length === 0;

/**
 * The post composer's fields as one draft on the device (the shared `useDraft`, one key per new post
 * or per edited post; kept 7 days), restored on return. `restored` says the fields came from a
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
