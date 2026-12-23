"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";

import { useVoteContext } from "@/components/content/posting-provider";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { Slider } from "@/components/ui/slider";
import { toast } from "@/components/ui/toast";
import { VOTE_PRESETS, type VotePreferences } from "@/domain/vote/vote";
import { saveVotePreferences } from "@/domain/vote/vote.actions";

/**
 * /settings: the weight a one-click vote uses, upvote and downvote separately (default 100 %). The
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
      <Slider
        value={value[key]}
        onValueChange={(percent) => setValue((current) => ({ ...current, [key]: percent }))}
        min={1}
        max={100}
        label={label}
        valueText={(percent) => w("percent", { percent })}
      />
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={`${label}: ${w("presets")}`}>
        {VOTE_PRESETS.map((preset) => (
          <Button key={preset} variant="secondary" size="sm" aria-pressed={value[key] === preset} onClick={() => setValue((current) => ({ ...current, [key]: preset }))}>
            {w("percent", { percent: preset })}
          </Button>
        ))}
      </div>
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
