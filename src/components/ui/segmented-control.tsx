"use client";

import { Toggle } from "@base-ui/react/toggle";
import { ToggleGroup } from "@base-ui/react/toggle-group";
import { cn } from "cn";

import { CONTROL_SIZE } from "@/components/ui/control";
import type { IconComponent } from "@/components/ui/icons";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

export type SegmentedOption<T extends string> = { value: T; label: string; icon: IconComponent };

/**
 * A small choice of one option among two or three, shown as icons on a sunken track: a display
 * preference that applies at once and has no URL of its own (the posts feed's Card / Compact view).
 * Each option is a toggle button (`aria-pressed`) named by its label, with the label as a tooltip;
 * arrow keys move between them. `value` null: none pressed yet (the choice is not known on the
 * server). 36px high (the sm control), so it sits quietly at the end of a row of pills.
 */
export function SegmentedControl<T extends string>({
  label,
  options,
  value,
  onValueChange,
}: {
  label: string;
  options: readonly SegmentedOption<T>[];
  value: T | null;
  onValueChange: (value: T) => void;
}) {
  return (
    <ToggleGroup
      aria-label={label}
      value={value === null ? [] : [value]}
      onValueChange={(next) => {
        const chosen = next[0];
        if (chosen !== undefined) onValueChange(chosen as T);
      }}
      data-slot="segmented-control"
      className={cn("inline-flex items-center gap-0.5 rounded-full bg-accent p-0.5", CONTROL_SIZE.sm.height)}
    >
      {options.map(({ value: option, label: optionLabel, icon: Icon }) => (
        <Tooltip key={option}>
          <TooltipTrigger
            render={
              <Toggle
                value={option}
                aria-label={optionLabel}
                className="focus-ring inline-flex h-full cursor-pointer items-center justify-center rounded-full px-2.5 text-muted-foreground transition-colors hover:text-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-card [&_svg]:size-4"
              />
            }
          >
            <Icon aria-hidden />
          </TooltipTrigger>
          <TooltipContent>{optionLabel}</TooltipContent>
        </Tooltip>
      ))}
    </ToggleGroup>
  );
}
