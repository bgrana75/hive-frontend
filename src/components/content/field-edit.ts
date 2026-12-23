"use client";

import { useSyncExternalStore } from "react";

import { changedSpan, type TextEdit } from "@/lib/markdown-format";

/**
 * Applies a pure edit to a textarea so the browser's own undo and redo keep working: only the
 * span that changed is replaced, with the browser's editing command (which fires the field's
 * input event, so the controlled value follows). Where that command is missing (tests, old
 * browsers), the new text goes through `onChange` instead. The selection is set afterwards.
 */
export function applyFieldEdit(field: HTMLTextAreaElement | null, value: string, edit: TextEdit, onChange: (value: string) => void): void {
  if (!field) {
    onChange(edit.text);
    return;
  }
  field.focus();
  if (edit.text !== value) {
    const span = changedSpan(value, edit.text);
    field.setSelectionRange(span.start, span.end);
    let native = false;
    try {
      native = typeof document.execCommand === "function" && (span.insert === "" ? document.execCommand("delete") : document.execCommand("insertText", false, span.insert));
    } catch {
      native = false;
    }
    if (!native || field.value !== edit.text) onChange(edit.text);
  }
  field.setSelectionRange(edit.selectionStart, edit.selectionEnd);
  // A fallback change re-renders the field first; put the selection back after that.
  requestAnimationFrame(() => {
    if (document.activeElement === field) field.setSelectionRange(edit.selectionStart, edit.selectionEnd);
  });
}

const APPLE = /Mac|iPhone|iPad|iPod/;

/** Whether this is an Apple device (⌘ shortcuts). False on the server and while hydrating. */
export function useApplePlatform(): boolean {
  return useSyncExternalStore(
    () => () => undefined,
    () => APPLE.test(navigator.platform || navigator.userAgent),
    () => false,
  );
}
