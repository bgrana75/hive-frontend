/**
 * The composer's text edits, pure: each takes the text and the selection and returns the new text
 * and selection (or null when the edit does not apply and the browser should do its default), so
 * the textarea stays a plain controlled field and every edit is tested without a browser. Only
 * markdown that THE content renderer keeps is written here (headings, emphasis, strikethrough,
 * code, quotes, lists, tables, rules, `<center>` and the `pull-left` / `pull-right` classes Hive
 * front-ends share).
 */

export interface TextEdit {
  text: string;
  selectionStart: number;
  selectionEnd: number;
}

/** Marks wrapped around the selection, toggled. */
export type InlineFormat = "bold" | "italic" | "strike" | "code";
/** Prefixes at the start of each selected line, toggled. */
export type LineFormat = "heading2" | "heading3" | "quote" | "bulletList" | "numberedList";
/** Lines put between an opening and a closing line, toggled. */
export type BlockFormat = "codeBlock" | "center";
export type MarkdownFormat = InlineFormat | LineFormat | BlockFormat | "rule";

const INLINE_MARKS: Readonly<Record<InlineFormat, string>> = { bold: "**", italic: "_", strike: "~~", code: "`" };
const HEADING_LEVEL: Readonly<Partial<Record<LineFormat, number>>> = { heading2: 2, heading3: 3 };
const BLOCK_FENCES: Readonly<Record<BlockFormat, { open: string; close: string; gap: string }>> = {
  codeBlock: { open: "```", close: "```", gap: "\n" },
  center: { open: "<center>", close: "</center>", gap: "\n\n" },
};

/** Applies a toolbar format to the selection `start`–`end` of `text`. */
export function applyMarkdownFormat(text: string, start: number, end: number, format: MarkdownFormat): TextEdit {
  if (format in INLINE_MARKS) return toggleInline(text, start, end, INLINE_MARKS[format as InlineFormat]);
  if (format === "codeBlock" || format === "center") return toggleBlock(text, start, end, format);
  if (format === "rule") return insertBlock(text, start, end, "---");
  return toggleLines(text, start, end, format as LineFormat);
}

// ---------------------------------------------------------------------------------------------
// Inline marks

const WORD_CHAR = /[\p{L}\p{N}'’-]/u;

/** The word around a caret, or null when the caret is not in or at the edge of a word. */
function wordAt(text: string, at: number): [number, number] | null {
  let start = at;
  let end = at;
  while (start > 0 && WORD_CHAR.test(text[start - 1] ?? "")) start -= 1;
  while (end < text.length && WORD_CHAR.test(text[end] ?? "")) end += 1;
  return start === end ? null : [start, end];
}

/**
 * Wraps the selection in `mark`, or removes the mark when it is already there (just outside or
 * at the edges of the selection). With nothing selected it works on the word at the caret; with no
 * word, it inserts the pair and puts the caret between (pressing again removes the empty pair).
 * Spaces at the selection's edges stay outside the marks, as markdown needs.
 */
function toggleInline(text: string, start: number, end: number, mark: string): TextEdit {
  const caret = start === end ? start : null;
  if (caret !== null) [start, end] = wordAt(text, caret) ?? [start, end];
  const m = mark.length;
  const selected = text.slice(start, end);
  const keepCaret = (shift: number): TextEdit | null => (caret === null ? null : { text: "", selectionStart: caret + shift, selectionEnd: caret + shift });
  if (text.slice(start - m, start) === mark && text.slice(end, end + m) === mark) {
    const next = text.slice(0, start - m) + selected + text.slice(end + m);
    const moved = keepCaret(-m);
    return moved ? { ...moved, text: next } : { text: next, selectionStart: start - m, selectionEnd: end - m };
  }
  if (selected.length >= 2 * m && selected.startsWith(mark) && selected.endsWith(mark)) {
    const inner = selected.slice(m, -m);
    const next = text.slice(0, start) + inner + text.slice(end);
    const moved = keepCaret(caret !== null && caret > start ? -m : 0);
    return moved ? { ...moved, text: next } : { text: next, selectionStart: start, selectionEnd: start + inner.length };
  }
  const lead = selected.length - selected.trimStart().length;
  const trail = selected.length - selected.trimEnd().length;
  const from = start + Math.min(lead, selected.length);
  const to = Math.max(from, end - trail);
  const next = text.slice(0, from) + mark + text.slice(from, to) + mark + text.slice(to);
  const moved = keepCaret(m);
  return moved ? { ...moved, text: next } : { text: next, selectionStart: from + m, selectionEnd: to + m };
}

// ---------------------------------------------------------------------------------------------
// Line prefixes

const HEADING = /^#{1,6}\s+/;
const QUOTE = /^>\s?/;
/** A list item's start: indent, marker (`-`, `*`, `+`, `1.`, `1)`), spaces, and a task box. */
const LIST_ITEM = /^(\s*)([-*+]|(\d{1,9})([.)]))(\s+)(\[[ xX]\]\s+)?/;
const LIST_MARKER = /^(\s*)([-*+]|\d{1,9}[.)])\s+/;

interface LineSpan {
  /** Offset of the first line's start and of the last line's end. */
  from: number;
  to: number;
  lines: string[];
}

/** The whole lines the selection touches (a selection ending at a line's start leaves that line out). */
function selectedLines(text: string, start: number, end: number): LineSpan {
  const from = text.lastIndexOf("\n", start - 1) + 1;
  const last = end > start && text[end - 1] === "\n" ? end - 1 : end;
  const lineEnd = text.indexOf("\n", Math.max(last, from));
  const to = lineEnd === -1 ? text.length : lineEnd;
  return { from, to, lines: text.slice(from, to).split("\n") };
}

/**
 * Replaces each line's prefix (`[oldPrefixLength, newPrefix]` per line) and maps the selection:
 * a position inside a line's text keeps its place in that text; one inside the old prefix goes to
 * the end of the new one.
 */
function rewritePrefixes(text: string, start: number, end: number, span: LineSpan, prefixes: [number, string][]): TextEdit {
  let oldOffset = span.from;
  let newOffset = span.from;
  let selectionStart = start;
  let selectionEnd = end;
  const out = span.lines.map((line, index) => {
    const [oldLength, prefix] = prefixes[index] ?? [0, ""];
    const map = (position: number) => newOffset + prefix.length + Math.max(0, position - oldOffset - oldLength);
    const lineEnd = oldOffset + line.length;
    if (start >= oldOffset && start <= lineEnd) selectionStart = map(start);
    if (end >= oldOffset && end <= lineEnd) selectionEnd = map(end);
    const rewritten = prefix + line.slice(oldLength);
    oldOffset = lineEnd + 1;
    newOffset += rewritten.length + 1;
    return rewritten;
  });
  const next = text.slice(0, span.from) + out.join("\n") + text.slice(span.to);
  const shift = next.length - text.length;
  if (start > span.to) selectionStart = start + shift;
  if (end > span.to) selectionEnd = end + shift;
  return { text: next, selectionStart, selectionEnd: Math.max(selectionStart, selectionEnd) };
}

/**
 * Headings, quotes and lists on every selected line, toggled: when every (non-empty) line already
 * has the format it is removed, otherwise it is added, replacing another heading level or list
 * kind. Numbered lists count from 1. Blank lines in a longer selection stay blank, except in quotes.
 */
function toggleLines(text: string, start: number, end: number, format: LineFormat): TextEdit {
  const span = selectedLines(text, start, end);
  const single = span.lines.length === 1;
  const counts = (line: string) => single || format === "quote" || line.trim() !== "";
  const level = HEADING_LEVEL[format];

  if (level !== undefined) {
    const own = "#".repeat(level) + " ";
    const has = (line: string) => (line.match(HEADING)?.[0] ?? "").trimEnd() === own.trimEnd();
    const remove = span.lines.filter(counts).every(has);
    return rewritePrefixes(text, start, end, span, span.lines.map((line) => {
      const old = line.match(HEADING)?.[0].length ?? 0;
      return counts(line) ? [old, remove ? "" : own] : [0, ""];
    }));
  }
  if (format === "quote") {
    const remove = span.lines.every((line) => QUOTE.test(line));
    return rewritePrefixes(text, start, end, span, span.lines.map((line) => (remove ? [line.match(QUOTE)?.[0].length ?? 0, ""] : [0, "> "])));
  }
  const numbered = format === "numberedList";
  const isKind = (line: string) => {
    const marker = line.match(LIST_ITEM);
    return marker !== null && (marker[3] !== undefined) === numbered;
  };
  const remove = span.lines.filter(counts).every(isKind);
  let number = 0;
  return rewritePrefixes(text, start, end, span, span.lines.map((line) => {
    if (!counts(line)) return [0, ""];
    const marker = line.match(LIST_MARKER);
    const indent = marker?.[1] ?? "";
    const old = marker?.[0].length ?? 0;
    if (remove) return [old, indent];
    number += 1;
    return [old, indent + (numbered ? `${number}. ` : "- ")];
  }));
}

// ---------------------------------------------------------------------------------------------
// Blocks

/** `before` and `after` padded so `block` sits on lines of its own with a blank line around it. */
function blockPadding(before: string, after: string): { lead: string; trail: string } {
  const lead = before === "" || before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n";
  const trail = after.startsWith("\n\n") ? "" : after.startsWith("\n") ? "\n" : "\n\n";
  return { lead, trail };
}

/**
 * Replaces the selection with `block` on lines of its own (a blank line before and after, as
 * markdown needs for tables, rules and HTML wrappers). `select` is the part of the block to select
 * afterwards (offsets in the block); by default the caret goes after it.
 */
export function insertBlock(text: string, start: number, end: number, block: string, select?: [number, number]): TextEdit {
  const before = text.slice(0, start);
  const after = text.slice(end);
  const { lead, trail } = blockPadding(before, after);
  const at = start + lead.length;
  const [from, to] = select ?? [block.length + trail.length, block.length + trail.length];
  return { text: before + lead + block + trail + after, selectionStart: at + from, selectionEnd: at + to };
}

/**
 * A code block or a centred block around the selected lines, toggled: when the lines right around
 * them (blank lines skipped) are already the opening and closing lines, those are removed. With
 * nothing on the caret's line, an empty block is inserted with the caret inside.
 */
function toggleBlock(text: string, start: number, end: number, format: BlockFormat): TextEdit {
  const { open, close, gap } = BLOCK_FENCES[format];
  const span = selectedLines(text, start, end);
  const lines = text.split("\n");
  const first = text.slice(0, span.from).split("\n").length - 1;
  const last = first + span.lines.length - 1;
  let above = first - 1;
  while (above >= 0 && lines[above]?.trim() === "" && format === "center") above -= 1;
  let below = last + 1;
  while (below < lines.length && lines[below]?.trim() === "" && format === "center") below += 1;
  const opens = format === "codeBlock" ? (lines[above] ?? "").trim().startsWith(open) : lines[above]?.trim() === open;
  if (above >= 0 && below < lines.length && opens && lines[below]?.trim() === close) {
    const kept = [...lines.slice(0, above), ...lines.slice(first, last + 1), ...lines.slice(below + 1)];
    const removedBefore = lines.slice(above, first).join("\n").length + 1;
    return { text: kept.join("\n"), selectionStart: start - removedBefore, selectionEnd: end - removedBefore };
  }
  const body = span.lines.join("\n");
  const block = open + gap + body + gap + close;
  const { lead, trail } = blockPadding(text.slice(0, span.from), text.slice(span.to));
  const next = text.slice(0, span.from) + lead + block + trail + text.slice(span.to);
  const bodyStart = span.from + lead.length + open.length + gap.length;
  if (body.trim() === "") return { text: next, selectionStart: bodyStart, selectionEnd: bodyStart };
  return { text: next, selectionStart: bodyStart + (start - span.from), selectionEnd: bodyStart + (end - span.from) };
}

/** A small starter table: a header row with `headers`, its separator and `rows` empty rows; the first header is selected. */
export function insertTable(text: string, start: number, end: number, headers: readonly string[], rows = 2): TextEdit {
  const row = (cells: readonly string[]) => `| ${cells.join(" | ")} |`;
  const block = [row(headers), row(headers.map(() => "---")), ...Array.from({ length: rows }, () => row(headers.map(() => " ")))].join("\n");
  const first = headers[0] ?? "";
  return insertBlock(text, start, end, block, [2, 2 + first.length]);
}

// ---------------------------------------------------------------------------------------------
// Links and images

const URL_PATTERN = /^https?:\/\/[^\s<>"]+$/i;

/** Whether `text` is one web address (what a pasted link or a link field may hold). */
export const isWebUrl = (text: string): boolean => URL_PATTERN.test(text.trim());

/** A URL safe inside markdown's `( )`: spaces and parentheses escaped. */
const markdownUrl = (url: string) => url.trim().replace(/ /g, "%20").replace(/\(/g, "%28").replace(/\)/g, "%29");
/** Text safe inside markdown's `[ ]`. */
const markdownLabel = (label: string) => label.replace(/[[\]\\]/g, (char) => `\\${char}`).replace(/\s*\n\s*/g, " ");

/** Replaces the selection with `[label](url)` (the URL alone when there is no label); the caret goes after it. */
export function insertLink(text: string, start: number, end: number, link: { label: string; url: string }): TextEdit {
  const label = link.label.trim() || link.url.trim();
  const inserted = `[${markdownLabel(label)}](${markdownUrl(link.url)})`;
  const caret = start + inserted.length;
  return { text: text.slice(0, start) + inserted + text.slice(end), selectionStart: caret, selectionEnd: caret };
}

/** What the link dialog starts with: the selected text as the label, or as the address when it is one. */
export function linkDialogStart(text: string, start: number, end: number): { label: string; url: string } {
  const selected = text.slice(start, end);
  return isWebUrl(selected) ? { label: "", url: selected.trim() } : { label: selected, url: "" };
}

/** A web address pasted over selected text (not itself an address, on one line) links that text; otherwise null (a normal paste). */
export function pasteAsLink(text: string, start: number, end: number, pasted: string): TextEdit | null {
  const selected = text.slice(start, end);
  if (start === end || !isWebUrl(pasted) || isWebUrl(selected) || selected.includes("\n")) return null;
  return insertLink(text, start, end, { label: selected, url: pasted });
}

export type ImageAlignment = "none" | "center" | "left" | "right";

/** Wrappers Hive front-ends render the same way (condenser's whitelist), and so does ours. */
const IMAGE_WRAPPERS: Readonly<Record<Exclude<ImageAlignment, "none">, [string, string]>> = {
  center: ["<center>", "</center>"],
  left: ['<div class="pull-left">', "</div>"],
  right: ['<div class="pull-right">', "</div>"],
};

/** `![alt](url)`, wrapped for its alignment (blank lines inside, so every markdown renderer parses the image). */
export function imageMarkdownBlock({ url, alt, align }: { url: string; alt: string; align: ImageAlignment }): string {
  const image = `![${markdownLabel(alt.trim())}](${markdownUrl(url)})`;
  if (align === "none") return image;
  const [open, close] = IMAGE_WRAPPERS[align];
  return `${open}\n\n${image}\n\n${close}`;
}

/** Inserts an image on lines of its own at the selection; the caret goes after it. */
export function insertImage(text: string, start: number, end: number, image: { url: string; alt: string; align: ImageAlignment }): TextEdit {
  return insertBlock(text, start, end, imageMarkdownBlock(image));
}

// ---------------------------------------------------------------------------------------------
// Keys: Enter in lists, Tab to indent

/**
 * Enter at the end of (or inside) a list item or a quoted line: the next line starts with the
 * next marker (numbers count up; a task box starts empty). Enter on an empty item ends the list
 * (the marker is removed). Null when the caret is not on such a line, or there is a selection.
 */
export function continueList(text: string, start: number, end: number): TextEdit | null {
  if (start !== end) return null;
  const lineStart = text.lastIndexOf("\n", start - 1) + 1;
  const lineEndIndex = text.indexOf("\n", start);
  const lineEnd = lineEndIndex === -1 ? text.length : lineEndIndex;
  const line = text.slice(lineStart, lineEnd);
  const item = line.match(LIST_ITEM);
  const quote = item ? null : line.match(/^(\s*>\s?)+/);
  const prefix = item?.[0] ?? quote?.[0];
  if (prefix === undefined || start - lineStart < prefix.length) return null;
  if (line.slice(prefix.length).trim() === "") {
    // An empty item: end the list or quote here.
    return { text: text.slice(0, lineStart) + text.slice(lineEnd), selectionStart: lineStart, selectionEnd: lineStart };
  }
  let next = prefix;
  if (item) {
    const [, indent, marker, number, delimiter, spaces, task] = item;
    const nextMarker = number !== undefined ? `${Number(number) + 1}${delimiter}` : marker;
    next = `${indent}${nextMarker}${spaces}${task ? "[ ] " : ""}`;
  }
  const inserted = `\n${next}`;
  const caret = start + inserted.length;
  return { text: text.slice(0, start) + inserted + text.slice(start), selectionStart: caret, selectionEnd: caret };
}

/**
 * Tab / Shift+Tab on list items: indents the selected items under the item above (to its text's
 * column, so the nesting renders in every CommonMark renderer), or moves them back out a level.
 * Null when a selected line is not a list item, or there is nothing to do, so the key moves focus
 * as usual.
 */
export function indentListItems(text: string, start: number, end: number, outdent: boolean): TextEdit | null {
  const span = selectedLines(text, start, end);
  const items = span.lines.map((line) => line.match(LIST_MARKER));
  if (items.some((item, index) => item === null && (span.lines[index] ?? "").trim() !== "")) return null;
  const firstItem = items.find((item) => item !== null);
  if (!firstItem) return null;
  const indent = firstItem[1]?.length ?? 0;
  const above = text.slice(0, span.from).split("\n").slice(0, -1).reverse();
  let delta = 0;
  if (outdent) {
    const parent = above.map((line) => line.match(LIST_MARKER)).find((item) => item !== null && (item[1]?.length ?? 0) < indent);
    delta = (parent?.[1]?.length ?? 0) - indent;
  } else {
    const sibling = above.map((line) => line.match(LIST_MARKER)).find((item) => item !== null && (item[1]?.length ?? 0) <= indent);
    if (sibling && (sibling[1]?.length ?? 0) === indent) delta = (sibling[0].length ?? 0) - indent;
  }
  if (delta === 0) return null;
  return rewritePrefixes(text, start, end, span, span.lines.map((line, index) => {
    if (items[index] === null) return [0, ""];
    const current = line.match(/^\s*/)?.[0].length ?? 0;
    return [current, " ".repeat(Math.max(0, current + delta))];
  }));
}

// ---------------------------------------------------------------------------------------------
// Applying an edit to a field

/**
 * The one span that changed between `before` and `after` (common start and end kept), so a field
 * can replace just that span with the browser's own editing command and keep its undo history.
 */
export function changedSpan(before: string, after: string): { start: number; end: number; insert: string } {
  let start = 0;
  const max = Math.min(before.length, after.length);
  while (start < max && before[start] === after[start]) start += 1;
  let tail = 0;
  while (tail < max - start && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail += 1;
  return { start, end: before.length - tail, insert: after.slice(start, after.length - tail) };
}

// ---------------------------------------------------------------------------------------------
// Shortcuts

/** A keyboard shortcut with the platform's main modifier (⌘ on Apple, Ctrl elsewhere). `code` is the physical key (`KeyB`, `Digit7`, `Period`). */
export interface Shortcut {
  code: string;
  shift?: boolean;
  alt?: boolean;
}

export interface KeyPress {
  code: string;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

const keyName = (code: string) => (code === "Period" ? "." : code.replace(/^(Key|Digit)/, ""));

/** Whether a key press is the shortcut, on Apple devices (`mac`) or elsewhere. */
export function matchesShortcut(press: KeyPress, shortcut: Shortcut, mac: boolean): boolean {
  const mod = mac ? press.metaKey && !press.ctrlKey : press.ctrlKey && !press.metaKey;
  return mod && press.code === shortcut.code && press.shiftKey === Boolean(shortcut.shift) && press.altKey === Boolean(shortcut.alt);
}

/** How a shortcut is written for people: "⌥⇧⌘7" on Apple devices, "Ctrl+Alt+Shift+7" elsewhere. */
export function shortcutText(shortcut: Shortcut, mac: boolean): string {
  const key = keyName(shortcut.code);
  if (mac) return `${shortcut.alt ? "⌥" : ""}${shortcut.shift ? "⇧" : ""}⌘${key}`;
  return ["Ctrl", shortcut.alt ? "Alt" : null, shortcut.shift ? "Shift" : null, key].filter(Boolean).join("+");
}

/** The shortcut for `aria-keyshortcuts` ("Meta+Shift+7", "Control+B"). */
export function shortcutAria(shortcut: Shortcut, mac: boolean): string {
  return [mac ? "Meta" : "Control", shortcut.alt ? "Alt" : null, shortcut.shift ? "Shift" : null, keyName(shortcut.code)].filter(Boolean).join("+");
}

// ---------------------------------------------------------------------------------------------
// @mention and #tag suggestions

/** What the caret is typing: an account after `@`, or a tag after `#`. */
export interface Fragment {
  kind: "mention" | "tag";
  /** What follows the sign, lower case. */
  query: string;
  /** Where the sign starts and the fragment ends (the caret). */
  start: number;
  end: number;
}

/** Characters suggestions start from, at least. Below this nothing is asked. */
export const FRAGMENT_MIN_LENGTH = 2;
const MENTION_FRAGMENT = /(^|[\s([{>"'])@([a-z0-9.-]{1,16})$/i;
const TAG_FRAGMENT = /(^|[\s([{>"'])#([\p{L}\p{N}-]{1,24})$/u;
const FRAGMENT_CHAR = /[\p{L}\p{N}._-]/u;

/**
 * The @mention or #tag being typed at the caret (`caret` = selection start and end), or null: the
 * sign starts a word (line start, a space or an opening bracket or quote before it; never inside a
 * URL or an e-mail address), at least FRAGMENT_MIN_LENGTH characters follow it, the caret is at the
 * fragment's end, and it is not in code (an open code fence above, or an open backtick on its line).
 */
export function fragmentAt(text: string, start: number, end: number): Fragment | null {
  if (start !== end || FRAGMENT_CHAR.test(text[end] ?? "")) return null;
  const before = text.slice(0, end);
  const lineStart = before.lastIndexOf("\n") + 1;
  const line = before.slice(lineStart);
  const fences = before.split("\n").filter((row) => row.trimStart().startsWith("```")).length;
  if (fences % 2 === 1 || (line.match(/`/g)?.length ?? 0) % 2 === 1) return null;
  for (const [kind, pattern] of [["mention", MENTION_FRAGMENT], ["tag", TAG_FRAGMENT]] as const) {
    const match = line.match(pattern);
    if (!match || match.index === undefined) continue;
    const query = match[2].toLowerCase();
    if (query.length < FRAGMENT_MIN_LENGTH) return null;
    const signAt = lineStart + match.index + match[1].length;
    return { kind, query, start: signAt, end };
  }
  return null;
}

/** The fragment replaced by the accepted `@name` or `#tag`, with a space after it unless one follows; the caret after that. */
export function acceptFragment(text: string, fragment: Fragment, value: string): TextEdit {
  const sign = fragment.kind === "mention" ? "@" : "#";
  const space = /^\s/.test(text.slice(fragment.end)) ? "" : " ";
  const inserted = `${sign}${value}${space}`;
  const caret = fragment.start + inserted.length + (space === "" ? 1 : 0);
  return { text: text.slice(0, fragment.start) + inserted + text.slice(fragment.end), selectionStart: caret, selectionEnd: caret };
}
