"use client";

import type { Ref } from "react";

export type FilePickerProps = {
  /** Call `.click()` on it from a button: the browser's file dialog opens. */
  ref: Ref<HTMLInputElement>;
  /** File types offered (MIME types, comma-separated). */
  accept: string;
  multiple?: boolean;
  /** The chosen files; the picker is cleared afterwards, so the same file can be chosen again. */
  onFiles: (files: File[]) => void;
};

/**
 * The browser's file dialog without a visible control: a hidden file input that a Button opens (the
 * composer's image tool). Not focusable and hidden from assistive tech: the button is the control.
 */
export function FilePicker({ ref, accept, multiple = false, onFiles }: FilePickerProps) {
  return (
    <input
      ref={ref}
      type="file"
      accept={accept}
      multiple={multiple}
      hidden
      tabIndex={-1}
      aria-hidden
      data-slot="file-picker"
      onChange={(event) => {
        const files = Array.from(event.currentTarget.files ?? []);
        event.currentTarget.value = "";
        if (files.length > 0) onFiles(files);
      }}
    />
  );
}
