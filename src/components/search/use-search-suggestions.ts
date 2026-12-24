"use client";

import { useEffect, useState } from "react";

import type { SearchSuggestions } from "@/domain/search/search";

/** Wait this long after the last keystroke before asking for suggestions. */
const SUGGEST_DELAY_MS = 200;
/** Where suggestions come from (src/app/api/search/suggest/route.ts). */
const SUGGEST_URL = "/api/search/suggest";

export type SuggestionStatus = "idle" | "loading" | "failed" | "rate-limited";

/**
 * Suggestions (communities, people, topics) for `text`, a parsed query of at least the minimum
 * length, or null for none: asked after a pause in typing, and a newer text cancels the request in
 * flight. Nothing is asked for null. The ONE client of `GET /api/search/suggest` (the search box,
 * the composer's @mention and #tag suggestions).
 */
export function useSearchSuggestions(text: string | null): { suggestions: SearchSuggestions | null; status: SuggestionStatus } {
  const [state, setState] = useState<{ text: string | null; suggestions: SearchSuggestions | null; status: SuggestionStatus }>({
    text: null,
    suggestions: null,
    status: "idle",
  });
  useEffect(() => {
    if (text === null) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setState((current) => ({ ...current, text, status: "loading" }));
      fetch(`${SUGGEST_URL}?q=${encodeURIComponent(text)}`, { signal: controller.signal, headers: { accept: "application/json" } })
        .then(async (response) => {
          if (response.status === 429) return setState({ text, suggestions: null, status: "rate-limited" });
          if (!response.ok) return setState({ text, suggestions: null, status: "failed" });
          setState({ text, suggestions: (await response.json()) as SearchSuggestions, status: "idle" });
        })
        .catch((error: unknown) => {
          if (!(error instanceof DOMException && error.name === "AbortError")) setState({ text, suggestions: null, status: "failed" });
        });
    }, SUGGEST_DELAY_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [text]);
  // Suggestions for an older text are not shown under a newer one.
  return text !== null && state.text === text ? state : { suggestions: null, status: text === null ? "idle" : "loading" };
}
