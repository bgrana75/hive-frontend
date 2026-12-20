import type { RadioGroup as RadioGroupPrimitive } from "@base-ui/react/radio-group";

import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";

import { FieldError, FieldHint, useFieldIds, type FieldTextProps } from "./field-parts";

export type RadioOption = { value: string; label: string };

export type RadioGroupFieldProps = FieldTextProps &
  Omit<RadioGroupPrimitive.Props, "className" | "children"> & { options: RadioOption[] };

/** A labelled group of radio buttons: one choice from a few visible options. */
export function RadioGroupField({ label, hint, error, options, ...props }: RadioGroupFieldProps) {
  const ids = useFieldIds(hint, error);
  return (
    <div data-slot="field" data-invalid={ids.invalid || undefined} className="flex flex-col gap-2">
      <span id={ids.labelId} className="text-sm leading-snug font-semibold">
        {label}
      </span>
      <RadioGroup aria-labelledby={ids.labelId} aria-describedby={ids.describedBy} aria-invalid={ids.invalid || undefined} {...props}>
        {options.map((option) => (
          <label key={option.value} className="flex min-h-10 cursor-pointer items-center gap-3 text-sm font-medium">
            <RadioGroupItem value={option.value} />
            {option.label}
          </label>
        ))}
      </RadioGroup>
      {hint ? <FieldHint id={ids.hintId}>{hint}</FieldHint> : null}
      {error ? <FieldError id={ids.errorId}>{error}</FieldError> : null}
    </div>
  );
}
