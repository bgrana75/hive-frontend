import { describe, expect, it } from "vitest";

import { SHORT_URL_LENGTH, shortUrlText } from "./short-url";

describe("shortUrlText", () => {
  it("drops the scheme, www. and a lone trailing slash", () => {
    expect(shortUrlText("https://www.example.com/")).toBe("example.com");
    expect(shortUrlText("http://example.com/a")).toBe("example.com/a");
    expect(shortUrlText("https://example.com/a/")).toBe("example.com/a/");
  });

  it("cuts a long URL to the length with an ellipsis, host first", () => {
    const text = shortUrlText("https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL1234567890&index=3");
    expect(text).toBe("youtube.com/watch?v=dQw4w9WgXcQ…");
    expect(text.length).toBe(SHORT_URL_LENGTH);
  });

  it("keeps a URL that fits as it is", () => {
    expect(shortUrlText("https://peakd.com/@alice")).toBe("peakd.com/@alice");
    expect(shortUrlText("https://a.co/x", 10)).toBe("a.co/x");
  });

  it("cuts even a long host", () => {
    expect(shortUrlText("https://a-very-long-subdomain.of-a-long-domain-name.example.org/path", 20)).toBe("a-very-long-subdoma…");
  });
});
