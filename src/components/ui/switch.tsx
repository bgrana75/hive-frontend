"use client";

import { Switch as SwitchPrimitive } from "@base-ui/react/switch";

/** An on/off setting that applies immediately. Use SwitchField for the labelled version. */
export function Switch(props: Omit<SwitchPrimitive.Root.Props, "className">) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className="focus-ring group/switch relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border border-input bg-background p-0.5 transition-colors after:absolute after:-inset-2 data-checked:border-primary data-checked:bg-primary data-disabled:cursor-not-allowed data-disabled:opacity-50"
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className="pointer-events-none block size-4.5 rounded-full bg-muted-foreground transition-transform data-checked:translate-x-5 data-checked:bg-primary-foreground"
      />
    </SwitchPrimitive.Root>
  );
}
