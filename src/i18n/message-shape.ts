import type { MessageTree } from "./messages";

/**
 * The shape of an ICU message, for checking a translation against English (`messages.test.ts`):
 * its arguments (`{name}`, `{count, plural, …}`, `{kind, select, …}`, `{n, number}`) with the
 * options of each plural and select, and its rich-text tags (`<strong>…</strong>`). Words are not
 * part of the shape. A small reader of the ICU syntax next-intl uses, quotes included
 * (`'{'` is a literal brace, `''` an apostrophe); not a full parser.
 */
export interface MessageShape {
  /** "name" for a simple argument, "count:plural[one,other]" for a plural, sorted. */
  arguments: string[];
  /** Tag names, sorted. */
  tags: string[];
}

export function messageShape(message: string): MessageShape {
  const args = new Set<string>();
  const tags = new Set<string>();
  read(message, args, tags);
  return { arguments: [...args].sort(), tags: [...tags].sort() };
}

/** Every key of a messages tree, as dotted paths, with its message. */
export function flatMessages(tree: MessageTree, prefix = ""): Map<string, string> {
  const out = new Map<string, string>();
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") out.set(path, value);
    else for (const [inner, message] of flatMessages(value, path)) out.set(inner, message);
  }
  return out;
}

/** Reads the text of a message (or of one plural/select option), collecting arguments and tags. */
function read(text: string, args: Set<string>, tags: Set<string>): void {
  let i = 0;
  while (i < text.length) {
    const char = text[i];
    if (char === "'") {
      i = skipQuote(text, i);
    } else if (char === "{") {
      const end = matchingBrace(text, i);
      readArgument(text.slice(i + 1, end), args, tags);
      i = end + 1;
    } else if (char === "<") {
      const tag = /^<\/?([a-zA-Z][\w-]*)>/.exec(text.slice(i));
      if (tag) tags.add(tag[1]);
      i += tag ? tag[0].length : 1;
    } else {
      i++;
    }
  }
}

/** One argument's inside: `name`, `name, number`, or `name, plural|select|selectordinal, options`. */
function readArgument(inside: string, args: Set<string>, tags: Set<string>): void {
  const [name = "", type = "", ...rest] = splitTopLevel(inside);
  const kind = type.trim();
  if (kind !== "plural" && kind !== "select" && kind !== "selectordinal") {
    args.add(kind ? `${name.trim()}:${kind}` : name.trim());
    return;
  }
  const options: string[] = [];
  let body = rest.join(",");
  body = body.replace(/^\s*offset:\d+/, "");
  let i = 0;
  while (i < body.length) {
    const open = body.indexOf("{", i);
    if (open === -1) break;
    options.push(body.slice(i, open).trim());
    const end = matchingBrace(body, open);
    read(body.slice(open + 1, end), args, tags);
    i = end + 1;
  }
  args.add(`${name.trim()}:${kind}[${options.sort().join(",")}]`);
}

/** Splits on the commas outside nested braces, at most into name, type and the rest. */
function splitTopLevel(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}") depth--;
    else if (text[i] === "," && depth === 0 && parts.length < 2) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

function matchingBrace(text: string, open: number): number {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === "'") {
      i = skipQuote(text, i) - 1;
      continue;
    }
    if (text[i] === "{") depth++;
    else if (text[i] === "}" && --depth === 0) return i;
  }
  throw new Error(`Unbalanced braces in message: ${text}`);
}

/** Past an ICU quote at `i`: `''` is one apostrophe; `'` before a brace quotes up to the next `'`. */
function skipQuote(text: string, i: number): number {
  const next = text[i + 1];
  if (next === "'") return i + 2;
  if (next === "{" || next === "}") {
    const close = text.indexOf("'", i + 1);
    return close === -1 ? text.length : close + 1;
  }
  return i + 1;
}
