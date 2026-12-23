import { describe, expect, it } from "vitest";

import { applyMarkdownFormat } from "./markdown-format";

describe("the composer toolbar's markdown edits", () => {
  it("wraps the selection in bold or italic, and unwraps it when pressed again", () => {
    const bold = applyMarkdownFormat("say hello now", 4, 9, "bold");
    expect(bold).toEqual({ text: "say **hello** now", selectionStart: 6, selectionEnd: 11 });
    expect(applyMarkdownFormat(bold.text, bold.selectionStart, bold.selectionEnd, "bold")).toEqual({ text: "say hello now", selectionStart: 4, selectionEnd: 9 });
    expect(applyMarkdownFormat("", 0, 0, "italic")).toEqual({ text: "__", selectionStart: 1, selectionEnd: 1 });
  });

  it("makes a link of the selection with the URL selected for typing", () => {
    const link = applyMarkdownFormat("see docs", 4, 8, "link");
    expect(link.text).toBe("see [docs](https://)");
    expect(link.text.slice(link.selectionStart, link.selectionEnd)).toBe("https://");
    expect(applyMarkdownFormat("", 0, 0, "link").text).toBe("[text](https://)");
  });

  it("inserts an image by URL on its own line", () => {
    const image = applyMarkdownFormat("look", 4, 4, "image");
    expect(image.text).toBe("look\n![](https://)");
    expect(image.text.slice(image.selectionStart, image.selectionEnd)).toBe("https://");
  });

  it("quotes every selected line", () => {
    const quoted = applyMarkdownFormat("one\ntwo\nthree", 1, 6, "quote");
    expect(quoted.text).toBe("> one\n> two\nthree");
  });
});
