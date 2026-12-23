"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";

import { SwitchField } from "@/components/form/choice-field";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { toast } from "@/components/ui/toast";
import type { ContentPreferences, ContentPreferencesUpdate } from "@/domain/content/content-preference";
import { saveContentPreferences } from "@/domain/content/content-preference.actions";

import { useContentPreferences } from "./posting-provider";

export type ContentSettingsActions = { save: (update: ContentPreferencesUpdate) => Promise<{ success: boolean }> };

const SERVER_ACTIONS: ContentSettingsActions = { save: saveContentPreferences };

/**
 * /settings "Content": what the viewer sees. One switch, "Hide automated comments and snaps" (on by
 * default), with what counts as automated in plain words. A change is saved at once, rolled back if
 * the save fails, and handed to the page's preference store so open threads and the Snaps timeline
 * follow it without a reload. `actions` replaces the Server Action in tests and on /dev/ui.
 */
export function ContentSettings({ initial, actions = SERVER_ACTIONS }: { initial: ContentPreferences; actions?: ContentSettingsActions }) {
  const t = useTranslations("Settings.content");
  const store = useContentPreferences();
  const [preferences, setPreferences] = useState(initial);
  const [saving, startSaving] = useTransition();

  const change = (hideAutomated: boolean) => {
    const previous = preferences;
    setPreferences({ ...preferences, hideAutomated });
    startSaving(async () => {
      const result = await actions.save({ hideAutomated });
      if (result.success) {
        store.update({ hideAutomated });
        toast.success(t(hideAutomated ? "hidden" : "shown"), { id: "content-preferences" });
      } else {
        setPreferences(previous);
        toast.error(t("saveFailed"), { id: "content-preferences" });
      }
    });
  };

  return (
    <Card as="section" aria-labelledby="settings-content" data-slot="content-settings">
      <CardTitle>
        <span id="settings-content">{t("title")}</span>
      </CardTitle>
      <CardDescription>{t("description")}</CardDescription>
      <SwitchField
        label={t("hideAutomated")}
        hint={t("hideAutomatedHint")}
        checked={preferences.hideAutomated}
        disabled={saving}
        onCheckedChange={change}
      />
    </Card>
  );
}
