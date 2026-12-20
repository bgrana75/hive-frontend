import { Input, type InputProps } from "@/components/ui/input";

import { StackedField, type FieldTextProps } from "./field-parts";

export type TextFieldProps = FieldTextProps & Omit<InputProps, "id" | "aria-describedby" | "aria-invalid">;

/** A labelled single-line input with optional hint and error. */
export function TextField({ label, hint, error, required, ...props }: TextFieldProps) {
  return (
    <StackedField label={label} hint={hint} error={error} required={required}>
      {(ids) => (
        <Input
          id={ids.controlId}
          required={required}
          aria-describedby={ids.describedBy}
          aria-invalid={ids.invalid || undefined}
          {...props}
        />
      )}
    </StackedField>
  );
}
