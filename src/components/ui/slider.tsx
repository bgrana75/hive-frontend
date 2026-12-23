"use client";

import { Slider as SliderPrimitive } from "@base-ui/react/slider";
import type { Ref } from "react";

export type SliderProps = {
  value: number;
  onValueChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  /** Accessible name of the thumb. */
  label: string;
  /** How the value is read out ("75 %"). */
  valueText?: (value: number) => string;
  disabled?: boolean;
  /** The focusable thumb input (to focus it when a panel opens). */
  inputRef?: Ref<HTMLInputElement>;
};

/**
 * A single-value slider (the vote weight). Track and thumb use the form controls' tokens;
 * keyboard: arrows step, Page Up/Down jump, Home/End go to the ends. 40px tall touch area.
 */
export function Slider({ value, onValueChange, min = 0, max = 100, step = 1, label, valueText, disabled, inputRef }: SliderProps) {
  return (
    <SliderPrimitive.Root
      value={value}
      onValueChange={(next) => onValueChange(Array.isArray(next) ? Number(next[0]) : Number(next))}
      min={min}
      max={max}
      step={step}
      disabled={disabled}
      data-slot="slider"
      className="w-full data-disabled:opacity-50"
    >
      <SliderPrimitive.Control className="flex h-10 w-full touch-none items-center select-none">
        <SliderPrimitive.Track className="relative h-1.5 w-full rounded-full bg-accent">
          <SliderPrimitive.Indicator className="rounded-full bg-foreground" />
          <SliderPrimitive.Thumb
            inputRef={inputRef}
            getAriaLabel={() => label}
            getAriaValueText={valueText ? (_formatted, raw) => valueText(raw) : undefined}
            className="focus-ring size-5 rounded-full border-2 border-foreground bg-background"
          />
        </SliderPrimitive.Track>
      </SliderPrimitive.Control>
    </SliderPrimitive.Root>
  );
}
