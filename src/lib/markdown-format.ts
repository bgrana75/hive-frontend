/**
 * The composer toolbar's text edits, pure: each takes the text and the selection and returns the
 * new text and selection, so the textarea stays a plain controlled field and the edits are tested
 * without a browser.
 */

export type MarkdownFormat = "bold" | "italic" | "link" | "quote" | "image";

export interface TextEdit {
  text: string;
  selectionStart: number;
  selectionEnd: number;
}

const WRAPS: Partial<Record<MarkdownFormat, string>> = { bold: "**", italic: "_" };

/**
 * Applies `format` to the selection:
 * - bold / italic wrap it (or remove the wrap when it is already there); empty selection places
 *   the cursor between the markers;
 * - link: `[text](url)` with "url" selected (an empty selection gets "text" too);
 * - image: `![](url)` with "url" selected, on its own line;
 * - quote: `> ` at the start of every selected line.
 */
export function applyMarkdownFormat(text: string, start: number, end: number, format: MarkdownFormat, placeholder = { text: "text", url: "https://" }): TextEdit {
  const selected = text.slice(start, end);
  const before = text.slice(0, start);
  const after = text.slice(end);
  const wrap = WRAPS[format];
  if (wrap) {
    if (before.endsWith(wrap) && after.startsWith(wrap)) {
      return { text: before.slice(0, -wrap.length) + selected + after.slice(wrap.length), selectionStart: start - wrap.length, selectionEnd: end - wrap.length };
    }
    return { text: before + wrap + selected + wrap + after, selectionStart: start + wrap.length, selectionEnd: end + wrap.length };
  }
  if (format === "link") {
    const label = selected || placeholder.text;
    const inserted = `[${label}](${placeholder.url})`;
    const urlStart = start + label.length + 3;
    return { text: before + inserted + after, selectionStart: urlStart, selectionEnd: urlStart + placeholder.url.length };
  }
  if (format === "image") {
    const lead = before === "" || before.endsWith("\n") ? "" : "\n";
    const inserted = `${lead}![${selected}](${placeholder.url})`;
    const urlStart = start + lead.length + selected.length + 4;
    return { text: before + inserted + after, selectionStart: urlStart, selectionEnd: urlStart + placeholder.url.length };
  }
  // quote
  const lineStart = before.lastIndexOf("\n") + 1;
  const block = text.slice(lineStart, end);
  const quoted = block
    .split("\n")
    .map((line) => `> ${line}`)
    .join("\n");
  const added = quoted.length - block.length;
  return { text: text.slice(0, lineStart) + quoted + after, selectionStart: start + 2, selectionEnd: end + added };
}
