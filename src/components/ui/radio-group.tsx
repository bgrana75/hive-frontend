"use client";

import { Radio as RadioPrimitive } from "@base-ui/react/radio";
import { RadioGroup as RadioGroupPrimitive } from "@base-ui/react/radio-group";

import { CheckIcon } from "@/components/ui/icons";

/** One choice from a few visible options. Use RadioGroupField for the labelled version. */
export function RadioGroup(props: Omit<RadioGroupPrimitive.Props, "className">) {
  return <RadioGroupPrimitive data-slot="radio-group" className="flex flex-col gap-3" {...props} />;
}

export function RadioGroupItem(props: Omit<RadioPrimitive.Root.Props, "className">) {
  return (
    <RadioPrimitive.Root
      data-slot="radio-group-item"
      className="focus-ring relative flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-full border border-input bg-background transition-colors after:absolute after:-inset-2.5 aria-invalid:border-destructive data-checked:border-primary data-checked:bg-primary data-disabled:cursor-not-allowed data-disabled:opacity-50"
      {...props}
    >
      <RadioPrimitive.Indicator data-slot="radio-group-indicator" className="size-2 rounded-full bg-primary-foreground" />
    </RadioPrimitive.Root>
  );
}

/** A row of picture tiles, one chosen (a post's cover). Arrow keys move the choice, as in any radio group. */
export function RadioTileGroup(props: Omit<RadioGroupPrimitive.Props, "className">) {
  return <RadioGroupPrimitive data-slot="radio-tile-group" className="flex flex-wrap gap-2" {...props} />;
}

/**
 * One tile: its content (a picture) in a square frame; the chosen one gets a ring and a check.
 * Needs an `aria-label` (the picture is decorative inside it).
 */
export function RadioTile({ children, ...props }: Omit<RadioPrimitive.Root.Props, "className"> & { "aria-label": string }) {
  return (
    <RadioPrimitive.Root
      data-slot="radio-tile"
      className="focus-ring group relative size-20 shrink-0 cursor-pointer overflow-hidden rounded-lg border border-border bg-muted transition-shadow data-checked:border-primary data-checked:ring-2 data-checked:ring-primary data-disabled:cursor-not-allowed data-disabled:opacity-50"
      {...props}
    >
      {children}
      <RadioPrimitive.Indicator
        data-slot="radio-tile-indicator"
        className="absolute top-1 right-1 flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground [&_svg]:size-3.5"
      >
        <CheckIcon />
      </RadioPrimitive.Indicator>
    </RadioPrimitive.Root>
  );
}
