import "server-only";

import { getDb } from "@/server/db";

import { contentPreferencesOf, DEFAULT_CONTENT_PREFERENCES, type ContentPreferences, type ContentPreferencesUpdate } from "./content-preference";

/** The account's display choices (Settings → Content, Language). No row = the defaults. Our database only, by primary key. */
export async function getContentPreferences(account: string): Promise<ContentPreferences> {
  const row = await getDb().contentPreference.findUnique({ where: { account }, select: { hideAutomated: true, locale: true } });
  return contentPreferencesOf(row);
}

/** Changes the choices named in `update`; the others keep their stored (or default) value. */
export async function saveContentPreferences(account: string, update: ContentPreferencesUpdate): Promise<void> {
  await getDb().contentPreference.upsert({
    where: { account },
    create: { account, ...DEFAULT_CONTENT_PREFERENCES, ...update },
    update,
  });
}
