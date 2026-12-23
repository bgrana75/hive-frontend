import { z } from "zod";

/**
 * The viewer's choices about what content they see (Settings → Content). Pure; the DAL is
 * `content-preference.data.ts`, the Server Action `content-preference.actions.ts`. Stored per
 * account (`content_preference`; no row = the defaults), delivered to the browser with the viewer
 * batch (`/api/viewer/state`, `preferences: true`) so public pages stay shared caches; logged-out
 * visitors get the defaults.
 *
 * `hideAutomated`: comments and snaps by automated accounts (`automated_account`, the detector in
 * src/domain/feed/feed.ts) are hidden. On by default. It changes only what the viewer sees: the
 * Hot rules that keep automated replies and authors from counting (AUTOMATED_REPLIER, the
 * automated-author penalty) are scoring and never follow it.
 */
export interface ContentPreferences {
  hideAutomated: boolean;
}

export const DEFAULT_CONTENT_PREFERENCES: ContentPreferences = { hideAutomated: true };

export const contentPreferencesSchema = z.object({ hideAutomated: z.boolean() });

/** A stored row (or none) as the preferences: anything missing or malformed is the default. */
export function contentPreferencesOf(row: unknown): ContentPreferences {
  const parsed = contentPreferencesSchema.safeParse(row);
  return parsed.success ? parsed.data : DEFAULT_CONTENT_PREFERENCES;
}
