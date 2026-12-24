"use client";

/** Styles that decide where text wraps and lines fall, copied from the textarea to its mirror. */
const MIRRORED = [
  "boxSizing",
  "width",
  "borderTopWidth",
  "borderRightWidth",
  "borderBottomWidth",
  "borderLeftWidth",
  "paddingTop",
  "paddingRight",
  "paddingBottom",
  "paddingLeft",
  "fontFamily",
  "fontSize",
  "fontWeight",
  "fontStyle",
  "fontVariant",
  "lineHeight",
  "letterSpacing",
  "wordSpacing",
  "textTransform",
  "textIndent",
  "tabSize",
] as const;

/**
 * Where a text position sits inside a textarea, in pixels from the field's top-left corner (its
 * scroll taken off), and the line's height: a hidden copy of the field with the same wrapping
 * styles holds the text up to `position` and a marker, whose offset is measured. No library; one
 * element, removed at once. Used to place the @mention / #tag suggestions under the caret.
 */
export function caretPosition(field: HTMLTextAreaElement, position: number): { top: number; left: number; lineHeight: number } {
  const style = window.getComputedStyle(field);
  const mirror = document.createElement("div");
  for (const property of MIRRORED) mirror.style[property] = style[property];
  Object.assign(mirror.style, { position: "absolute", visibility: "hidden", top: "0", left: "-9999px", whiteSpace: "pre-wrap", overflowWrap: "break-word", overflow: "hidden" });
  mirror.textContent = field.value.slice(0, position);
  const marker = document.createElement("span");
  marker.textContent = field.value.slice(position, position + 1) || ".";
  mirror.appendChild(marker);
  document.body.appendChild(mirror);
  const lineHeight = Number.parseFloat(style.lineHeight) || Number.parseFloat(style.fontSize) * 1.5 || 20;
  const result = { top: marker.offsetTop - field.scrollTop, left: marker.offsetLeft - field.scrollLeft, lineHeight };
  mirror.remove();
  return result;
}
