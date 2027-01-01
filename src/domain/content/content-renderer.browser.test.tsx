// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { expectSafeRender, XSS_VECTORS } from "@/test/render-corpus";
import { renderCorpusMatchesStoredFile } from "@/test/render-parity";

import { renderBody } from "./content-renderer";

/**
 * The content renderer in a browser (jsdom), as the client chain reads run it (docs/HAFSQL_NOTES.md
 * §20): the same output as on the server, and every XSS vector still neutralised once the output is
 * put into a live document.
 */
describe("content renderer parity: browser", () => {
  renderCorpusMatchesStoredFile();
});

describe("content renderer in the browser: XSS vectors in a live document", () => {
  it.each(XSS_VECTORS)("neutralises %s", (vector) => {
    const out = renderBody(vector, { variant: "post" });
    expectSafeRender(out);
    const host = document.createElement("div");
    host.innerHTML = out;
    expect(host.querySelector("script, style, iframe, object, embed, svg, math, form, input, textarea, base, link, meta")).toBeNull();
    for (const element of host.querySelectorAll("*")) {
      for (const { name, value } of element.attributes) {
        expect(name.startsWith("on"), `${element.tagName}[${name}]`).toBe(false);
        expect(name).not.toBe("style");
        if (name === "href" || name === "src") expect(value.trim().toLowerCase()).not.toMatch(/^(javascript|vbscript|data):/);
      }
    }
  });
});
