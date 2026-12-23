"use client";

import { useTranslations } from "next-intl";
import type { Ref } from "react";

import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { VOTE_PRESETS } from "@/domain/vote/vote";

/**
 * A vote weight, 1–100 %: the slider (arrows step 1 %, Page Up/Down 10 %, Home/End) and the quick
 * presets. Used by the weight control on each vote badge and by the default weights in Settings.
 */
export function VoteWeightPicker({
  value,
  onChange,
  label,
  sliderRef,
}: {
  value: number;
  onChange: (percent: number) => void;
  label: string;
  sliderRef?: Ref<HTMLInputElement>;
}) {
  const t = useTranslations("Vote.weight");
  return (
    <div className="flex flex-col gap-1" data-slot="vote-weight-picker">
      <Slider value={value} onValueChange={onChange} min={1} max={100} label={label} valueText={(percent) => t("percent", { percent })} inputRef={sliderRef} />
      <div className="grid grid-cols-5 gap-1" role="group" aria-label={`${label}: ${t("presets")}`}>
        {VOTE_PRESETS.map((preset) => (
          <Button
            key={preset}
            variant={value === preset ? "primary" : "secondary"}
            size="sm"
            className="w-full"
            aria-pressed={value === preset}
            onClick={() => onChange(preset)}
          >
            {t("percent", { percent: preset })}
          </Button>
        ))}
      </div>
    </div>
  );
}
