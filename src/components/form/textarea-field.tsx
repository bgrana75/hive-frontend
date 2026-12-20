import { Textarea, type TextareaProps } from "@/components/ui/textarea";

import { StackedField, type FieldTextProps } from "./field-parts";

export type TextareaFieldProps = FieldTextProps & Omit<TextareaProps, "id" | "aria-describedby" | "aria-invalid">;

/** A labelled multi-line input with optional hint and error. */
export function TextareaField({ label, hint, error, required, ...props }: TextareaFieldProps) {
  return (
    <StackedField label={label} hint={hint} error={error} required={required}>
      {(ids) => (
        <Textarea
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
