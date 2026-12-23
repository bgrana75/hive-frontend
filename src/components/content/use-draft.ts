"use client";

import { useState } from "react";

/** localStorage prefix of composer drafts. */
const DRAFT_PREFIX = "draft:";
/** Drafts older than this are dropped when read. */
const DRAFT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function readDraft(key: string): string {
  try {
    const raw = window.localStorage.getItem(DRAFT_PREFIX + key);
    if (!raw) return "";
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || !("body" in parsed) || !("at" in parsed)) return "";
    const { body, at } = parsed as { body: unknown; at: unknown };
    if (typeof body !== "string" || typeof at !== "number" || Date.now() - at > DRAFT_MAX_AGE_MS) return "";
    return body;
  } catch {
    return "";
  }
}

function writeDraft(key: string, body: string): void {
  try {
    if (body.trim() === "") window.localStorage.removeItem(DRAFT_PREFIX + key);
    else window.localStorage.setItem(DRAFT_PREFIX + key, JSON.stringify({ body, at: Date.now() }));
  } catch {
    // Storage full or blocked: the draft lives only in memory.
  }
}

/**
 * A composer's text, kept as a draft per target in localStorage (one key per reply target or edited
 * comment), restored on return, cleared by `clear()` after posting. `initial` (an edit's current
 * body) is used when there is no draft. Mount it with a `key` per target.
 */
export function useDraft(key: string, initial = ""): { value: string; setValue: (value: string) => void; clear: () => void } {
  // Composers mount in the browser (after a click), so the draft is read on first render.
  const [value, setState] = useState(() => (typeof window === "undefined" ? initial : readDraft(key) || initial));
  return {
    value,
    setValue: (next) => {
      setState(next);
      writeDraft(key, next);
    },
    clear: () => {
      setState("");
      writeDraft(key, "");
    },
  };
}
