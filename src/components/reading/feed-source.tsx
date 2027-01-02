"use client";

import { createContext, useContext, type ReactNode } from "react";

import type { FeedSource } from "@/domain/reading/reading";

const FeedSourceContext = createContext<FeedSource>("other");

/**
 * Names the list its cards are shown in (FEED_SOURCES, src/domain/reading/reading.ts) for the
 * impressions their `ImpressionMarker` reports: set once where a list is rendered. Measurement only:
 * nothing ranks or personalises by it. Without a provider a card's impressions are `other`.
 */
export function FeedSourceProvider({ source, children }: { source: FeedSource; children: ReactNode }) {
  return <FeedSourceContext.Provider value={source}>{children}</FeedSourceContext.Provider>;
}

/** The list the card is shown in (`other` outside every FeedSourceProvider). */
export const useFeedSource = (): FeedSource => useContext(FeedSourceContext);
