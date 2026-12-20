import type { Checkbox as CheckboxPrimitive } from "@base-ui/react/checkbox";
import type { Switch as SwitchPrimitive } from "@base-ui/react/switch";

import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";

import { FieldError, FieldHint, useFieldIds, type FieldTextProps } from "./field-parts";

/**
 * Control beside its label, hint and error below the label. The label wraps the control, which is
 * how Base UI checkboxes and switches get their accessible name and click target.
 */
function InlineField({
  label,
  hint,
  error,
  control,
}: FieldTextProps & { control: (ids: ReturnType<typeof useFieldIds>) => React.ReactNode }) {
  const ids = useFieldIds(hint, error);
  return (
    <div data-slot="field" data-invalid={ids.invalid || undefined} className="flex flex-col gap-1">
      <label className="flex min-h-10 cursor-pointer items-center gap-3 text-sm font-medium">
        {control(ids)}
        <span id={ids.labelId}>{label}</span>
      </label>
      {hint ? <FieldHint id={ids.hintId}>{hint}</FieldHint> : null}
      {error ? <FieldError id={ids.errorId}>{error}</FieldError> : null}
    </div>
  );
}

export type CheckboxFieldProps = FieldTextProps & Omit<CheckboxPrimitive.Root.Props, "className" | "id">;

/** A labelled checkbox: a choice submitted with the form. */
export function CheckboxField({ label, hint, error, ...props }: CheckboxFieldProps) {
  return (
    <InlineField
      label={label}
      hint={hint}
      error={error}
      control={(ids) => (
        <Checkbox id={ids.controlId} aria-describedby={ids.describedBy} aria-invalid={ids.invalid || undefined} {...props} />
      )}
    />
  );
}

export type SwitchFieldProps = FieldTextProps & Omit<SwitchPrimitive.Root.Props, "className" | "id">;

/** A labelled on/off switch: a setting that applies at once. */
export function SwitchField({ label, hint, error, ...props }: SwitchFieldProps) {
  return (
    <InlineField
      label={label}
      hint={hint}
      error={error}
      control={(ids) => (
        <Switch id={ids.controlId} aria-describedby={ids.describedBy} aria-invalid={ids.invalid || undefined} {...props} />
      )}
    />
  );
}
