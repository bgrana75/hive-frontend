"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";

import { useVoteContext } from "@/components/content/posting-provider";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { toast } from "@/components/ui/toast";
import type { VotePreferences } from "@/domain/vote/vote";
import { saveVotePreferences } from "@/domain/vote/vote.actions";

import { VoteWeightPicker } from "./vote-weight-picker";

/**
 * /settings: the weight the vote weight control starts at, upvote and downvote separately (default 100 %). The
 * vote weight control on every badge remembers its last choice into the same setting.
 */
export function VoteWeightSettings({ initial }: { initial: VotePreferences }) {
  const t = useTranslations("Settings.voting");
  const w = useTranslations("Vote.weight");
  const { setPreferences } = useVoteContext();
  const [value, setValue] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [saving, startSaving] = useTransition();
  const dirty = value.upPercent !== saved.upPercent || value.downPercent !== saved.downPercent;

  const save = () =>
    startSaving(async () => {
      const result = await saveVotePreferences(value);
      if (result.success) {
        setSaved(value);
        setPreferences(value);
        toast.success(t("saved"));
      } else toast.error(t("saveFailed"));
    });

  const row = (key: keyof VotePreferences, label: string) => (
    <div className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between">
        <span className="text-sm font-semibold">{label}</span>
        <span className="text-sm tabular-nums">{w("percent", { percent: value[key] })}</span>
      </div>
      <VoteWeightPicker value={value[key]} onChange={(percent) => setValue((current) => ({ ...current, [key]: percent }))} label={label} />
    </div>
  );

  return (
    <Card as="section" aria-labelledby="settings-voting" data-slot="vote-weight-settings">
      <CardTitle>
        <span id="settings-voting">{t("title")}</span>
      </CardTitle>
      <CardDescription>{t("description")}</CardDescription>
      {row("upPercent", t("up"))}
      {row("downPercent", t("down"))}
      <Button variant="primary" className="self-end" onClick={save} loading={saving} disabled={!dirty}>
        {t("save")}
      </Button>
    </Card>
  );
}
