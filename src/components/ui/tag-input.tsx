"use client";

import { cn } from "cn";
import { useState, type KeyboardEvent } from "react";

import { FIELD_SURFACE } from "@/components/ui/control";
import { CloseIcon } from "@/components/ui/icons";

export type TagInputProps = {
  values: readonly string[];
  /**
   * Called with typed text when the user ends a tag (Enter, comma, space, or leaving the field;
   * a paste with spaces or commas is passed whole, for the parent to split). Return true when it was taken: the text is then cleared.
   */
  onAdd: (text: string) => boolean;
  onRemove: (index: number) => void;
  /** Accessible name of each chip's remove button ("Remove photography"). */
  removeLabel: (value: string) => string;
  /** Typing is blocked at this many values (the chips stay removable). */
  max?: number;
  placeholder?: string;
  disabled?: boolean;
  id?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
  /** Placement only (margins, flex, width). */
  className?: string;
};

/** Keys that end a tag (Tab and leaving the field do too, through blur). Space too: tags have no spaces. */
const SEPARATORS = new Set(["Enter", ",", " "]);

/**
 * Several short values in one field, shown as removable chips with the typing area after them
 * (tags on a post). The parent decides what a valid value is (`onAdd`); this only collects text.
 * Backspace in an empty field removes the last chip. Use TagsField (src/components/form) for the
 * label, hint and error.
 */
export function TagInput({
  values,
  onAdd,
  onRemove,
  removeLabel,
  max,
  placeholder,
  disabled = false,
  className,
  ...aria
}: TagInputProps) {
  const [text, setText] = useState("");
  const full = max !== undefined && values.length >= max;

  const commit = () => {
    if (text.trim() !== "" && onAdd(text)) setText("");
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (SEPARATORS.has(event.key)) {
      // Enter never submits the form; a comma or space is never typed into a tag.
      event.preventDefault();
      commit();
    } else if (event.key === "Backspace" && text === "" && values.length > 0) {
      event.preventDefault();
      onRemove(values.length - 1);
    }
  };

  return (
    <div
      data-slot="tag-input"
      aria-disabled={disabled || undefined}
      className={cn(
        FIELD_SURFACE,
        "flex min-h-10 flex-wrap items-center gap-1.5 rounded-[20px] px-2 py-1.5 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring",
        aria["aria-invalid"] ? "border-destructive" : null,
        className,
      )}
    >
      {values.map((value, index) => (
        <span key={value} className="inline-flex h-7 items-center gap-0.5 rounded-full bg-muted pr-0.5 pl-2.5 text-[13px] font-medium text-foreground">
          {value}
          <button
            type="button"
            aria-label={removeLabel(value)}
            disabled={disabled}
            onClick={() => onRemove(index)}
            className="focus-ring flex size-6 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <CloseIcon aria-hidden className="size-3.5" />
          </button>
        </span>
      ))}
      <input
        type="text"
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={onKeyDown}
        onBlur={commit}
        onPaste={(event) => {
          const pasted = event.clipboardData.getData("text");
          if (!/[\s,]/.test(pasted)) return;
          event.preventDefault();
          if (onAdd(`${text}${pasted}`)) setText("");
        }}
        placeholder={values.length === 0 ? placeholder : undefined}
        disabled={disabled || full}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="done"
        className="min-w-24 flex-1 bg-transparent px-1.5 text-base outline-none placeholder:text-muted-foreground md:text-sm"
        {...aria}
      />
    </div>
  );
}
