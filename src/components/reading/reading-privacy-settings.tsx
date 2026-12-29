"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";

import { SwitchField } from "@/components/form/choice-field";
import { LegalNote } from "@/components/legal/legal-links";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { clearMyReadingHistory, savePersonalisation } from "@/domain/reading/reading.actions";

export type ReadingPrivacyActions = {
  save: (personalise: boolean) => Promise<{ success: boolean }>;
  clear: () => Promise<{ success: boolean }>;
};

const SERVER_ACTIONS: ReadingPrivacyActions = { save: savePersonalisation, clear: clearMyReadingHistory };

/**
 * /settings "Privacy": what reading signals are stored, in plain words; a switch to turn
 * personalisation off (collection stops and For you is no longer personal; nothing is deleted);
 * "Clear my reading history" behind a confirmation. `actions` replaces the Server Actions in tests
 * and on /dev/ui.
 */
export function ReadingPrivacySettings({ initial, actions = SERVER_ACTIONS }: { initial: boolean; actions?: ReadingPrivacyActions }) {
  const t = useTranslations("Settings.privacy");
  const [personalise, setPersonalise] = useState(initial);
  const [saving, startSaving] = useTransition();
  const [confirming, setConfirming] = useState(false);
  const [clearing, startClearing] = useTransition();

  const change = (next: boolean) => {
    setPersonalise(next);
    startSaving(async () => {
      const result = await actions.save(next);
      if (result.success) toast.success(t(next ? "turnedOn" : "turnedOff"), { id: "personalise" });
      else {
        setPersonalise(!next);
        toast.error(t("saveFailed"), { id: "personalise" });
      }
    });
  };

  const clear = () =>
    startClearing(async () => {
      const result = await actions.clear();
      if (result.success) {
        setConfirming(false);
        toast.success(t("cleared"), { id: "reading-clear" });
      } else toast.error(t("clearFailed"), { id: "reading-clear" });
    });

  return (
    <Card as="section" aria-labelledby="settings-privacy" data-slot="reading-privacy-settings">
      <CardTitle>
        <span id="settings-privacy">{t("title")}</span>
      </CardTitle>
      <CardDescription>{t("description")}</CardDescription>
      <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-muted-foreground">
        <li>{t("stored.impressions")}</li>
        <li>{t("stored.opens")}</li>
        <li>{t("stored.gallery")}</li>
        <li>{t("stored.reading")}</li>
      </ul>
      <p className="text-sm text-muted-foreground">{t("promise")}</p>
      <SwitchField label={t("toggle")} hint={t("toggleHint")} checked={personalise} disabled={saving} onCheckedChange={change} />
      <div className="flex flex-col gap-1.5">
        <Button variant="secondary" className="self-start" onClick={() => setConfirming(true)}>
          {t("clear")}
        </Button>
        <p className="text-xs text-muted-foreground">{t("clearHint")}</p>
      </div>
      <LegalNote message="settingsPrivacy" />
      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("confirmTitle")}</DialogTitle>
            <DialogDescription>{t("confirmBody")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button variant="ghost" />}>{t("cancel")}</DialogClose>
            <Button variant="primary" loading={clearing} onClick={clear}>
              {t("confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
