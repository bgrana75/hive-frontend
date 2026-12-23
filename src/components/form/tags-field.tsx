"use client";

import { useState } from "react";

import { TagInput, type TagInputProps } from "@/components/ui/tag-input";

import { StackedField, type FieldTextProps } from "./field-parts";

export type TagsFieldProps = FieldTextProps &
  Pick<TagInputProps, "removeLabel" | "max" | "placeholder" | "disabled"> & {
    values: readonly string[];
    onChange: (values: string[]) => void;
    /**
     * Typed text as a value, or the message saying why it is not one. Normalisation lives here
     * (the caller's one normaliser), so the chips always show the stored form.
     */
    parse: (text: string) => { ok: true; value: string } | { ok: false; message: string } | null;
  };

/**
 * A labelled list of short values as chips (post tags): typed text is checked with `parse`, a
 * duplicate is ignored, and a refused entry keeps the text and shows why under the field (until
 * the next change). `error` is the form's own message (e.g. "add at least one tag").
 */
export function TagsField({ label, hint, error, required, values, onChange, parse, ...props }: TagsFieldProps & { required?: boolean }) {
  const [refusal, setRefusal] = useState<string | null>(null);
  return (
    <StackedField label={label} hint={hint} error={refusal ?? error} required={required}>
      {(ids) => (
        <TagInput
          id={ids.controlId}
          aria-describedby={ids.describedBy}
          aria-invalid={ids.invalid || undefined}
          values={values}
          onAdd={(text) => {
            // One entry, or several pasted at once ("travel, food photo").
            const next = [...values];
            let message: string | null = null;
            for (const part of text.split(/[\s,]+/)) {
              const parsed = parse(part);
              if (parsed === null) continue;
              if (!parsed.ok) message ??= parsed.message;
              else if (!next.includes(parsed.value) && (props.max === undefined || next.length < props.max)) next.push(parsed.value);
            }
            setRefusal(message);
            if (next.length !== values.length) onChange(next);
            return message === null;
          }}
          onRemove={(index) => {
            setRefusal(null);
            onChange(values.filter((_, at) => at !== index));
          }}
          {...props}
        />
      )}
    </StackedField>
  );
}
