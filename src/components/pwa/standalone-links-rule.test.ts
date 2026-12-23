import { describe, expect, it } from "vitest";

import { externalLinkTarget } from "./standalone-links-rule";

const ORIGIN = "https://hivebr.app";

describe("links the installed app sends to the system browser", () => {
  it("sends links to other sites", () => {
    expect(externalLinkTarget("https://3speak.tv/watch?v=a/b", "", false, ORIGIN)).toBe("https://3speak.tv/watch?v=a/b");
    expect(externalLinkTarget("https://hiveblocks.com/tx/abc", "_self", false, ORIGIN)).toBe("https://hiveblocks.com/tx/abc");
  });

  it("keeps our own links, new-tab links, downloads and other schemes as they are", () => {
    expect(externalLinkTarget("https://hivebr.app/@alice", "", false, ORIGIN)).toBeNull();
    expect(externalLinkTarget("/snaps", "", false, ORIGIN)).toBeNull();
    expect(externalLinkTarget("https://3speak.tv/x", "_blank", false, ORIGIN)).toBeNull();
    expect(externalLinkTarget("https://example.com/file.zip", "", true, ORIGIN)).toBeNull();
    expect(externalLinkTarget("mailto:a@b.c", "", false, ORIGIN)).toBeNull();
    expect(externalLinkTarget("has://auth_req/abc", "", false, ORIGIN)).toBeNull();
  });
});
