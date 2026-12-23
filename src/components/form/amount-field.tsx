import { Button } from "@/components/ui/button";
import { Input, type InputProps } from "@/components/ui/input";

import { StackedField, type FieldTextProps } from "./field-parts";

export type AmountFieldProps = FieldTextProps &
  Omit<InputProps, "id" | "aria-describedby" | "aria-invalid" | "type" | "inputMode" | "max" | "min" | "step"> & {
    /** The "Max" button's label and action (fills in the whole available amount); omitted → no button. */
    maxAction?: { label: string; onMax: () => void };
  };

/**
 * A labelled amount entry: decimal keyboard on phones, no spinner, and an optional Max button on
 * the same row. The text is parsed by the caller with the one amount helper (`parseAmountInput`),
 * never as a float.
 */
export function AmountField({ label, hint, error, required, maxAction, ...props }: AmountFieldProps) {
  return (
    <StackedField label={label} hint={hint} error={error} required={required}>
      {(ids) => (
        <div className="flex items-center gap-2">
          <Input
            id={ids.controlId}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            spellCheck={false}
            required={required}
            aria-describedby={ids.describedBy}
            aria-invalid={ids.invalid || undefined}
            {...props}
          />
          {maxAction ? (
            <Button type="button" variant="secondary" onClick={maxAction.onMax} disabled={props.disabled}>
              {maxAction.label}
            </Button>
          ) : null}
        </div>
      )}
    </StackedField>
  );
}
