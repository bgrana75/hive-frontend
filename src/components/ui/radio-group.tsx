"use client";

import { Radio as RadioPrimitive } from "@base-ui/react/radio";
import { RadioGroup as RadioGroupPrimitive } from "@base-ui/react/radio-group";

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
