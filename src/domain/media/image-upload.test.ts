import { describe, expect, it } from "vitest";

import {
  IMAGE_HOSTER_MAX_BYTES,
  insertPlaceholder,
  MAX_UPLOAD_BYTES,
  precheckImageFile,
  removePlaceholder,
  replacePlaceholder,
  sniffImageType,
  uploadFileName,
  uploadPlaceholder,
} from "./image-upload";

const bytes = (...values: (number | string)[]) =>
  new Uint8Array(values.flatMap((value) => (typeof value === "string" ? [...value].map((c) => c.charCodeAt(0)) : [value])));

describe("sniffImageType: the file's own bytes decide, never its name or MIME type", () => {
  it("recognises JPEG, PNG, GIF and WebP", () => {
    expect(sniffImageType(bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0x10))).toBe("jpeg");
    expect(sniffImageType(bytes(0x89, "PNG", 0x0d, 0x0a, 0x1a, 0x0a, 0))).toBe("png");
    expect(sniffImageType(bytes("GIF89a", 1, 0))).toBe("gif");
    expect(sniffImageType(bytes("GIF87a"))).toBe("gif");
    expect(sniffImageType(bytes("RIFF", 0, 0, 0, 0, "WEBPVP8 "))).toBe("webp");
  });

  it("refuses SVG, HEIC, other RIFF files, text and truncated headers", () => {
    expect(sniffImageType(bytes('<svg xmlns="http://www.w3.org/2000/svg">'))).toBeNull();
    expect(sniffImageType(bytes('<?xml version="1.0"?><svg>'))).toBeNull();
    expect(sniffImageType(bytes(0, 0, 0, 0x18, "ftypheic"))).toBeNull();
    expect(sniffImageType(bytes("RIFF", 0, 0, 0, 0, "WAVEfmt "))).toBeNull();
    expect(sniffImageType(bytes("hello"))).toBeNull();
    expect(sniffImageType(bytes(0xff, 0xd8))).toBeNull();
    expect(sniffImageType(new Uint8Array())).toBeNull();
  });
});

describe("limits and names", () => {
  it("our cap is the smaller of 10 MB and the hoster's 15 MB", () => {
    expect(IMAGE_HOSTER_MAX_BYTES).toBe(15_000_000);
    expect(MAX_UPLOAD_BYTES).toBe(10_000_000);
  });

  it("the browser's pre-check refuses other types and files over the cap", () => {
    expect(precheckImageFile({ type: "image/png", size: 1000 })).toBeNull();
    expect(precheckImageFile({ type: "image/svg+xml", size: 10 })).toBe("wrong-type");
    expect(precheckImageFile({ type: "image/heic", size: 10 })).toBe("wrong-type");
    expect(precheckImageFile({ type: "image/jpeg", size: MAX_UPLOAD_BYTES + 1 })).toBe("too-large");
  });

  it("the stored file name is generic: a user's own file name never reaches the hoster", () => {
    expect(uploadFileName("jpeg")).toBe("image.jpg");
    expect(uploadFileName("webp")).toBe("image.webp");
  });
});

describe("placeholders in the text", () => {
  const placeholder = uploadPlaceholder("Uploading image 1…");

  it("goes on its own line at the caret", () => {
    expect(insertPlaceholder("", 0, placeholder)).toEqual({ text: `${placeholder}\n`, caret: placeholder.length + 1 });
    const middle = insertPlaceholder("before after", 6, placeholder);
    expect(middle.text).toBe(`before\n${placeholder}\n after`);
    expect(insertPlaceholder("line\n", 5, placeholder).text).toBe(`line\n${placeholder}\n`);
  });

  it("is replaced by the image, or removed with its line break, wherever the text moved it", () => {
    const text = `Intro\n${placeholder}\nmore`;
    expect(replacePlaceholder(`New first line\n${text}`, placeholder, "![](https://x/y.png)")).toBe("New first line\nIntro\n![](https://x/y.png)\nmore");
    expect(removePlaceholder(text, placeholder)).toBe("Intro\nmore");
    expect(replacePlaceholder("the writer deleted it", placeholder, "![](u)")).toBe("the writer deleted it");
  });
});
