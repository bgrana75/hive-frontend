import "server-only";

import { getDb } from "@/server/db";

import { contentPreferencesOf, type ContentPreferences } from "./content-preference";

/** The account's content choices (Settings → Content). No row = the defaults. Our database only, by primary key. */
export async function getContentPreferences(account: string): Promise<ContentPreferences> {
  const row = await getDb().contentPreference.findUnique({ where: { account }, select: { hideAutomated: true } });
  return contentPreferencesOf(row);
}

export async function saveContentPreferences(account: string, preferences: ContentPreferences): Promise<void> {
  await getDb().contentPreference.upsert({ where: { account }, create: { account, ...preferences }, update: preferences });
}
