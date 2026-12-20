"use client";

import { Checkbox as CheckboxPrimitive } from "@base-ui/react/checkbox";

import { CheckIcon } from "@/components/ui/icons";

/** A yes/no choice that is submitted with a form. Use CheckboxField for the labelled version. */
export function Checkbox(props: Omit<CheckboxPrimitive.Root.Props, "className">) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className="focus-ring peer relative flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-sm border border-input bg-background text-primary-foreground transition-colors after:absolute after:-inset-2.5 aria-invalid:border-destructive data-checked:border-primary data-checked:bg-primary data-disabled:cursor-not-allowed data-disabled:opacity-50"
      {...props}
    >
      <CheckboxPrimitive.Indicator data-slot="checkbox-indicator" className="flex [&_svg]:size-3.5">
        <CheckIcon aria-hidden strokeWidth={3} />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}
