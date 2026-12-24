import { describe, expect, it } from "vitest";

import {
  acceptFragment,
  applyMarkdownFormat,
  changedSpan,
  continueList,
  fragmentAt,
  imageMarkdownBlock,
  indentListItems,
  insertBlock,
  insertImage,
  insertLink,
  insertTable,
  isWebUrl,
  linkDialogStart,
  matchesShortcut,
  pasteAsLink,
  shortcutAria,
  shortcutText,
  type MarkdownFormat,
  type TextEdit,
} from "./markdown-format";

/** Writes `text` with `[` `]` marking the selection (or `|` the caret) as an edit, and back. */
function parse(marked: string): TextEdit {
  const caret = marked.indexOf("|");
  if (caret !== -1) return { text: marked.replace("|", ""), selectionStart: caret, selectionEnd: caret };
  const start = marked.indexOf("[[");
  const end = marked.indexOf("]]") - 2;
  return { text: marked.replace("[[", "").replace("]]", ""), selectionStart: start, selectionEnd: end };
}
function show(edit: TextEdit | null): string | null {
  if (edit === null) return null;
  const { text, selectionStart: a, selectionEnd: b } = edit;
  return a === b ? text.slice(0, a) + "|" + text.slice(a) : text.slice(0, a) + "[[" + text.slice(a, b) + "]]" + text.slice(b);
}
const apply = (marked: string, format: MarkdownFormat) => {
  const { text, selectionStart, selectionEnd } = parse(marked);
  return show(applyMarkdownFormat(text, selectionStart, selectionEnd, format));
};
const run = (marked: string, edit: (text: string, start: number, end: number) => TextEdit | null) => {
  const { text, selectionStart, selectionEnd } = parse(marked);
  return show(edit(text, selectionStart, selectionEnd));
};

describe("inline marks (bold, italic, strikethrough, code)", () => {
  it("wraps the selection and unwraps it when pressed again", () => {
    expect(apply("say [[hello]] now", "bold")).toBe("say **[[hello]]** now");
    expect(apply("say **[[hello]]** now", "bold")).toBe("say [[hello]] now");
    expect(apply("say [[**hello**]] now", "bold")).toBe("say [[hello]] now");
    expect(apply("[[gone]]", "strike")).toBe("~~[[gone]]~~");
    expect(apply("run [[npm i]]", "code")).toBe("run `[[npm i]]`");
    expect(apply("[[soft]]", "italic")).toBe("_[[soft]]_");
  });

  it("keeps spaces at the edges of the selection outside the marks", () => {
    expect(apply("a[[ word ]]b", "bold")).toBe("a **[[word]]** b");
  });

  it("works on the word at the caret, and keeps the caret where it was", () => {
    expect(apply("say hel|lo now", "bold")).toBe("say **hel|lo** now");
    expect(apply("say **hel|lo** now", "bold")).toBe("say hel|lo now");
    expect(apply("it's|", "italic")).toBe("_it's|_");
  });

  it("inserts an empty pair with the caret inside when there is no word, and removes it again", () => {
    expect(apply("|", "bold")).toBe("**|**");
    expect(apply("**|**", "bold")).toBe("|");
    expect(apply("end. |", "code")).toBe("end. `|`");
  });
});

describe("line formats (headings, quotes, lists)", () => {
  it("makes a heading of the caret's line, switches level, and removes it", () => {
    expect(apply("Ti|tle\nbody", "heading2")).toBe("## Ti|tle\nbody");
    expect(apply("## Ti|tle", "heading3")).toBe("### Ti|tle");
    expect(apply("## Ti|tle", "heading2")).toBe("Ti|tle");
  });

  it("quotes every selected line, blank ones too, and unquotes", () => {
    expect(apply("[[one\n\ntwo]]\nthree", "quote")).toBe("> [[one\n> \n> two]]\nthree");
    expect(apply("> [[one\n> two]]", "quote")).toBe("[[one\ntwo]]");
  });

  it("makes bulleted and numbered lists, skipping blank lines, and switches between them", () => {
    expect(apply("[[a\nb\n\nc]]", "bulletList")).toBe("- [[a\n- b\n\n- c]]");
    expect(apply("[[a\nb\nc]]", "numberedList")).toBe("1. [[a\n2. b\n3. c]]");
    expect(apply("- [[a\n- b]]", "numberedList")).toBe("1. [[a\n2. b]]");
    expect(apply("1. [[a\n2. b]]", "numberedList")).toBe("[[a\nb]]");
    expect(apply("  - [[a]]", "bulletList")).toBe("  [[a]]");
  });

  it("starts a list on an empty line with the caret after the marker", () => {
    expect(apply("text\n|", "bulletList")).toBe("text\n- |");
    expect(apply("|", "numberedList")).toBe("1. |");
  });

  it("leaves a selection that ends at the start of a line out of that line", () => {
    expect(apply("[[a\n]]b", "quote")).toBe("> [[a\n]]b");
  });
});

describe("blocks (code block, centre, rule, table)", () => {
  it("fences the selected lines on lines of their own, and removes the fence again", () => {
    expect(apply("intro\n[[let a = 1;]]\nend", "codeBlock")).toBe("intro\n\n```\n[[let a = 1;]]\n```\n\nend");
    expect(apply("```\nlet| a\n```", "codeBlock")).toBe("let| a");
  });

  it("inserts an empty code block with the caret inside", () => {
    expect(apply("|", "codeBlock")).toBe("```\n|\n```\n\n");
  });

  it("centres lines with <center>, blank lines inside so markdown is still parsed, and uncentres", () => {
    expect(apply("Hel|lo", "center")).toBe("<center>\n\nHel|lo\n\n</center>\n\n");
    expect(apply("<center>\n\nHel|lo\n\n</center>", "center")).toBe("Hel|lo");
  });

  it("puts a rule on its own line with blank lines around", () => {
    expect(apply("a|b", "rule")).toBe("a\n\n---\n\n|b");
    expect(apply("a\n\n|", "rule")).toBe("a\n\n---\n\n|");
  });

  it("inserts a starter table with the first header selected", () => {
    const edit = insertTable("Intro", 5, 5, ["Column 1", "Column 2"]);
    expect(show(edit)).toBe("Intro\n\n| [[Column 1]] | Column 2 |\n| --- | --- |\n|   |   |\n|   |   |\n\n");
  });

  it("insertBlock adds only the newlines that are missing", () => {
    expect(show(insertBlock("a\n\nb", 3, 3, "X"))).toBe("a\n\nX\n\n|b");
    expect(show(insertBlock("a\n", 2, 2, "X"))).toBe("a\n\nX\n\n|");
  });
});

describe("links", () => {
  it("replaces the selection with a link and puts the caret after it", () => {
    expect(run("see [[docs]] now", (t, s, e) => insertLink(t, s, e, { label: "docs", url: "https://a.io/x y" }))).toBe("see [docs](https://a.io/x%20y)| now");
    expect(show(insertLink("", 0, 0, { label: "", url: "https://a.io" }))).toBe("[https://a.io](https://a.io)|");
    expect(show(insertLink("", 0, 0, { label: "a [b]", url: "https://a.io/(x)" }))).toBe("[a \\[b\\]](https://a.io/%28x%29)|");
  });

  it("starts the dialog from the selection: a label, or an address when it is one", () => {
    expect(linkDialogStart("see docs", 4, 8)).toEqual({ label: "docs", url: "" });
    expect(linkDialogStart("https://a.io", 0, 12)).toEqual({ label: "", url: "https://a.io" });
  });

  it("links selected text when an address is pasted over it, and leaves other pastes alone", () => {
    expect(run("see [[docs]]", (t, s, e) => pasteAsLink(t, s, e, " https://a.io "))).toBe("see [docs](https://a.io)|");
    expect(run("see |", (t, s, e) => pasteAsLink(t, s, e, "https://a.io"))).toBeNull();
    expect(run("see [[docs]]", (t, s, e) => pasteAsLink(t, s, e, "not a link"))).toBeNull();
    expect(run("[[https://old.io]]", (t, s, e) => pasteAsLink(t, s, e, "https://a.io"))).toBeNull();
    expect(run("[[two\nlines]]", (t, s, e) => pasteAsLink(t, s, e, "https://a.io"))).toBeNull();
  });

  it("recognises one web address only", () => {
    expect(isWebUrl("https://a.io/x?y=1")).toBe(true);
    expect(isWebUrl("ftp://a.io")).toBe(false);
    expect(isWebUrl("https://a.io and more")).toBe(false);
  });
});

describe("images", () => {
  const url = "https://images.hive.blog/DQm/a.jpg";
  it("writes the image with its description, wrapped for its alignment", () => {
    expect(imageMarkdownBlock({ url, alt: "A cat", align: "none" })).toBe(`![A cat](${url})`);
    expect(imageMarkdownBlock({ url, alt: "", align: "center" })).toBe(`<center>\n\n![](${url})\n\n</center>`);
    expect(imageMarkdownBlock({ url, alt: "x", align: "left" })).toBe(`<div class="pull-left">\n\n![x](${url})\n\n</div>`);
    expect(imageMarkdownBlock({ url, alt: "x", align: "right" })).toBe(`<div class="pull-right">\n\n![x](${url})\n\n</div>`);
  });

  it("inserts it on lines of its own", () => {
    expect(show(insertImage("ab", 1, 1, { url, alt: "", align: "none" }))).toBe(`a\n\n![](${url})\n\n|b`);
  });
});

describe("Enter in lists and quotes", () => {
  it("continues bulleted, numbered, task and quoted lines", () => {
    expect(run("- one|", continueList)).toBe("- one\n- |");
    expect(run("  * one|", continueList)).toBe("  * one\n  * |");
    expect(run("9. nine|", continueList)).toBe("9. nine\n10. |");
    expect(run("1) a|", continueList)).toBe("1) a\n2) |");
    expect(run("- [x] done|", continueList)).toBe("- [x] done\n- [ ] |");
    expect(run("> said|", continueList)).toBe("> said\n> |");
  });

  it("splits an item at the caret", () => {
    expect(run("- one|two", continueList)).toBe("- one\n- |two");
  });

  it("ends the list on an empty item", () => {
    expect(run("- one\n- |", continueList)).toBe("- one\n|");
    expect(run("- one\n- |\nnext", continueList)).toBe("- one\n|\nnext");
    expect(run("> a\n> |", continueList)).toBe("> a\n|");
  });

  it("does nothing outside lists, inside the marker, or with a selection", () => {
    expect(run("plain|", continueList)).toBeNull();
    expect(run("-| one", continueList)).toBeNull();
    expect(run("- [[one]]", continueList)).toBeNull();
    expect(run("-not a list|", continueList)).toBeNull();
  });
});

describe("Tab and Shift+Tab in lists", () => {
  it("indents an item under the one above, to its text's column", () => {
    expect(run("- a\n- b|", (t, s, e) => indentListItems(t, s, e, false))).toBe("- a\n  - b|");
    expect(run("1. a\n2. b|", (t, s, e) => indentListItems(t, s, e, false))).toBe("1. a\n   2. b|");
    expect(run("- a\n[[- b\n- c]]", (t, s, e) => indentListItems(t, s, e, false))).toBe("- a\n  [[- b\n  - c]]");
  });

  it("moves an item back out to its parent's level", () => {
    expect(run("- a\n  - b|", (t, s, e) => indentListItems(t, s, e, true))).toBe("- a\n- b|");
    expect(run("1. a\n   - b|", (t, s, e) => indentListItems(t, s, e, true))).toBe("1. a\n- b|");
  });

  it("leaves Tab alone (focus moves on) outside lists and where nothing can move", () => {
    expect(run("text|", (t, s, e) => indentListItems(t, s, e, false))).toBeNull();
    expect(run("- first|", (t, s, e) => indentListItems(t, s, e, false))).toBeNull();
    expect(run("- top|", (t, s, e) => indentListItems(t, s, e, true))).toBeNull();
    expect(run("[[- a\ntext]]", (t, s, e) => indentListItems(t, s, e, false))).toBeNull();
  });
});

describe("the changed span (for edits that keep the browser's undo)", () => {
  it("finds the one span to replace", () => {
    expect(changedSpan("say hello", "say **hello**")).toEqual({ start: 4, end: 9, insert: "**hello**" });
    expect(changedSpan("say **hello**", "say hello")).toEqual({ start: 4, end: 13, insert: "hello" });
    expect(changedSpan("abc", "abc")).toEqual({ start: 3, end: 3, insert: "" });
    expect(changedSpan("", "x")).toEqual({ start: 0, end: 0, insert: "x" });
    expect(changedSpan("aaa", "aa")).toEqual({ start: 2, end: 3, insert: "" });
  });
});

describe("shortcuts", () => {
  const press = (code: string, mods: Partial<{ metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }>) => ({
    code,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    ...mods,
  });

  it("matches the platform's main modifier and the exact extra keys", () => {
    expect(matchesShortcut(press("KeyB", { ctrlKey: true }), { code: "KeyB" }, false)).toBe(true);
    expect(matchesShortcut(press("KeyB", { metaKey: true }), { code: "KeyB" }, true)).toBe(true);
    expect(matchesShortcut(press("KeyB", { metaKey: true }), { code: "KeyB" }, false)).toBe(false);
    expect(matchesShortcut(press("KeyB", { ctrlKey: true, shiftKey: true }), { code: "KeyB" }, false)).toBe(false);
    expect(matchesShortcut(press("Digit7", { ctrlKey: true, shiftKey: true }), { code: "Digit7", shift: true }, false)).toBe(true);
  });

  it("writes them for people and for assistive technology", () => {
    expect(shortcutText({ code: "KeyB" }, false)).toBe("Ctrl+B");
    expect(shortcutText({ code: "Digit2", alt: true }, false)).toBe("Ctrl+Alt+2");
    expect(shortcutText({ code: "Digit7", shift: true }, true)).toBe("⇧⌘7");
    expect(shortcutText({ code: "Period", shift: true }, false)).toBe("Ctrl+Shift+.");
    expect(shortcutAria({ code: "KeyK" }, true)).toBe("Meta+K");
    expect(shortcutAria({ code: "Digit8", shift: true }, false)).toBe("Control+Shift+8");
  });
});

describe("@mention and #tag fragments", () => {
  const at = (marked: string) => {
    const { text, selectionStart, selectionEnd } = parse(marked);
    return fragmentAt(text, selectionStart, selectionEnd);
  };

  it("finds an account or a tag being typed at the caret, from two characters", () => {
    expect(at("hi @al|")).toEqual({ kind: "mention", query: "al", start: 3, end: 6 });
    expect(at("@Bob.X|")).toEqual({ kind: "mention", query: "bob.x", start: 0, end: 6 });
    expect(at("(#tra|")).toEqual({ kind: "tag", query: "tra", start: 1, end: 5 });
    expect(at("line\n#café|")).toEqual({ kind: "tag", query: "café", start: 5, end: 10 });
  });

  it("asks nothing for one character, mid-word, inside URLs, e-mail addresses or code, or with a selection", () => {
    expect(at("hi @a|")).toBeNull();
    expect(at("hi @al|ice")).toBeNull();
    expect(at("mail me@al|")).toBeNull();
    expect(at("https://x.com/@al|")).toBeNull();
    expect(at("## Ti|")).toBeNull();
    expect(at("run `@al|")).toBeNull();
    expect(at("```\n@al|")).toBeNull();
    expect(at("```\ncode\n```\n@al|")).toEqual({ kind: "mention", query: "al", start: 13, end: 16 });
    expect(at("hi [[@al]]")).toBeNull();
  });

  it("replaces only the fragment, with a space after it unless one follows", () => {
    const fragment = { kind: "mention" as const, query: "al", start: 3, end: 6 };
    expect(show(acceptFragment("hi @al", fragment, "alice"))).toBe("hi @alice |");
    expect(show(acceptFragment("hi @al there", fragment, "alice"))).toBe("hi @alice |there");
    expect(show(acceptFragment("#tr", { kind: "tag", query: "tr", start: 0, end: 3 }, "travel"))).toBe("#travel |");
  });
});
