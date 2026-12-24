import type { Select as SelectPrimitive } from "@base-ui/react/select";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

import { StackedField, type FieldTextProps } from "./field-parts";

export type SelectOption = { value: string; label: string };

export type SelectFieldProps = FieldTextProps &
  Omit<SelectPrimitive.Root.Props<string>, "items" | "children" | "multiple"> & {
    options: SelectOption[];
    /** Shown while nothing is chosen. */
    placeholder?: string;
    /** A visible heading that names the select instead of its own label (StackedField). */
    labelledBy?: string;
  };

/** A labelled single choice from a list, with optional hint and error. */
export function SelectField({ label, hint, error, required, options, placeholder, labelledBy, ...props }: SelectFieldProps) {
  return (
    <StackedField label={label} hint={hint} error={error} required={required} labelFor={false} labelledBy={labelledBy}>
      {(ids) => (
        <Select items={options} required={required} {...props}>
          <SelectTrigger
            id={ids.controlId}
            aria-labelledby={ids.labelId}
            aria-describedby={ids.describedBy}
            aria-invalid={ids.invalid || undefined}
          >
            <SelectValue placeholder={placeholder} />
          </SelectTrigger>
          <SelectContent>
            {options.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </StackedField>
  );
}
