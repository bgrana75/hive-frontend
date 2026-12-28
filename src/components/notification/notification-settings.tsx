"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { SwitchField } from "@/components/form/choice-field";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { toast } from "@/components/ui/toast";
import { NOTIFICATION_SETTING_KEYS, type NotificationSettings as Settings } from "@/domain/notification/notification";
import { saveNotificationSettings } from "@/domain/notification/notification.actions";

/**
 * /settings "Notifications": whether opening the notifications marks them read, then one switch per kind (what shows under All and counts on the badge).
 * A switch applies at once: it flips, the setting is saved, and it flips back with a message when
 * saving fails. `save` replaces the Server Action on /dev/ui.
 */
export function NotificationSettings({ initial, save = saveNotificationSettings }: { initial: Settings; save?: typeof saveNotificationSettings }) {
  const t = useTranslations("Settings.notifications");
  const [settings, setSettings] = useState(initial);
  const [saving, setSaving] = useState<keyof Settings | null>(null);

  const toggle = async (key: keyof Settings, on: boolean) => {
    const before = settings;
    const next = { ...settings, [key]: on };
    setSettings(next);
    setSaving(key);
    const result = await save(next);
    setSaving(null);
    if (!result.success) {
      setSettings(before);
      toast.error(t("saveFailed"));
    }
  };

  return (
    <Card as="section" aria-labelledby="settings-notifications" data-slot="notification-settings">
      <CardTitle>
        <span id="settings-notifications">{t("title")}</span>
      </CardTitle>
      <CardDescription>{t("description")}</CardDescription>
      <div className="flex flex-col">
        <SwitchField
          label={t("autoRead")}
          hint={t("autoReadHint")}
          checked={settings.autoRead}
          disabled={saving !== null}
          onCheckedChange={(on) => void toggle("autoRead", on)}
        />
        {NOTIFICATION_SETTING_KEYS.map((key) => (
          <SwitchField
            key={key}
            label={t(`kinds.${key}`)}
            hint={key === "vote" ? t("voteHint") : undefined}
            checked={settings[key]}
            disabled={saving !== null}
            onCheckedChange={(on) => void toggle(key, on)}
          />
        ))}
      </div>
    </Card>
  );
}
