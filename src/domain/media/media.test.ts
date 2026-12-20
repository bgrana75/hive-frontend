import { describe, expect, it } from "vitest";

import { avatarUrl, proxiedImageUrl, sizedImageUrl } from "./media";

const SOURCE = "https://files.peakd.com/file/peakd-hive/hiveio/Eo8RPwT4kQnGyvkNp9Vx6JbHGLKhCLfgaPuWJaDqPDEBVxjQRQ2ZXmPZfNjgfKTwoVq.png";
// What images.hive.blog itself redirects /640x0/<SOURCE> to (checked 2026-12-19).
const PROXIED =
  "https://images.hive.blog/p/k75bsZMwYNu2L3iBMXq5y7xeiy1isFJsZxnMZSXuXEsxe4ee1cUkGyPVTuZLAaoiYtNr1tuGt6CCeow2AsMvdMEH577aYxrP4EEEdtyv9c37XsszWinVTAvhqUCJFHZgVGbLicXYMcXR6nHNYxpvzcTnJ5Fvs4tTY?format=match&mode=fit";

describe("proxiedImageUrl", () => {
  it("encodes the source URL the way the proxy does", () => {
    expect(proxiedImageUrl(SOURCE)).toBe(PROXIED);
  });

  it("refuses anything that is not an http(s) URL", () => {
    expect(proxiedImageUrl("javascript:alert(1)")).toBeNull();
    expect(proxiedImageUrl("data:image/png;base64,AA==")).toBeNull();
    expect(proxiedImageUrl("not a url")).toBeNull();
    expect(proxiedImageUrl(`https://x.example/${"a".repeat(2000)}.jpg`)).toBeNull();
  });

  it("unwraps the older sized proxy form instead of proxying the proxy", () => {
    expect(proxiedImageUrl(`https://images.hive.blog/0x0/${SOURCE}`)).toBe(PROXIED);
    expect(proxiedImageUrl(`https://images.hive.blog/640x480/${SOURCE}`)).toBe(PROXIED);
  });

  it("keeps an already proxied image without its old size", () => {
    expect(proxiedImageUrl(`${PROXIED}&width=200`)).toBe(PROXIED);
  });
});

describe("sizedImageUrl", () => {
  it("adds the width to a proxied URL", () => {
    expect(sizedImageUrl(PROXIED, 640)).toBe(`${PROXIED}&width=640`);
    expect(sizedImageUrl(`${PROXIED}&width=200`, 1280.4)).toBe(`${PROXIED}&width=1280`);
  });

  it("passes other URLs through", () => {
    expect(sizedImageUrl("/icon.svg", 64)).toBe("/icon.svg");
  });
});

describe("avatarUrl", () => {
  it("builds the proxy avatar URL", () => {
    expect(avatarUrl("hiveio")).toBe("https://images.hive.blog/u/hiveio/avatar/small");
    expect(avatarUrl("hive-194913", "medium")).toBe("https://images.hive.blog/u/hive-194913/avatar/medium");
  });
});
