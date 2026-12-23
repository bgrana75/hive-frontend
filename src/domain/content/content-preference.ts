import { z } from "zod";

import { LOCALES, type Locale } from "@/i18n/locales";

/**
 * The viewer's display choices: what content they see (Settings → Content) and the language the
 * site speaks to them (Settings → Language). Pure; the DAL is `content-preference.data.ts`, the
 * Server Action `content-preference.actions.ts`. Stored per account (`content_preference`; no row
 * = the defaults), delivered to the browser with the viewer batch (`/api/viewer/state`,
 * `preferences: true`) so public pages stay shared caches; logged-out visitors get the defaults.
 *
 * `hideAutomated`: comments and snaps by automated accounts (`automated_account`, the detector in
 * src/domain/feed/feed.ts) are hidden. On by default. It changes only what the viewer sees: the
 * Hot rules that keep automated replies and authors from counting (AUTOMATED_REPLIER, the
 * automated-author penalty) are scoring and never follow it.
 *
 * `locale`: the language the user chose, null when they never chose (the browser's language then
 * decides). It comes first: the browser copies it into the language cookie the proxy reads
 * (`LocaleSync`, docs/I18N.md §2).
 */
export interface ContentPreferences {
  hideAutomated: boolean;
  locale: Locale | null;
}

export const DEFAULT_CONTENT_PREFERENCES: ContentPreferences = { hideAutomated: true, locale: null };

const localeSchema = z.enum(LOCALES).nullable();

export const contentPreferencesSchema = z.object({ hideAutomated: z.boolean(), locale: localeSchema });

/** What one save may change: any of the choices, at least one; the others stay as stored. */
export const contentPreferencesUpdateSchema = z
  .object({ hideAutomated: z.boolean(), locale: localeSchema })
  .partial()
  .refine((update) => Object.keys(update).length > 0);
export type ContentPreferencesUpdate = z.infer<typeof contentPreferencesUpdateSchema>;

/** A stored row (or none) as the preferences: anything missing or malformed is its default. */
export function contentPreferencesOf(row: unknown): ContentPreferences {
  const parsed = z
    .object({
      hideAutomated: z.boolean().catch(DEFAULT_CONTENT_PREFERENCES.hideAutomated),
      locale: localeSchema.catch(DEFAULT_CONTENT_PREFERENCES.locale),
    })
    .safeParse(row ?? {});
  return parsed.success ? parsed.data : DEFAULT_CONTENT_PREFERENCES;
}
