import { describe, expect, it } from "vitest";

import { nodeFlags, usesAsyncContextFrame } from "./async-context";

describe("usesAsyncContextFrame", () => {
  it("is on by default from Node 24, and on 22 and 23 only with the flag", () => {
    expect(usesAsyncContextFrame("v24.1.0", [])).toBe(true);
    expect(usesAsyncContextFrame("v24.1.0", ["--no-async-context-frame"])).toBe(false);
    expect(usesAsyncContextFrame("v22.24.0", [])).toBe(false);
    expect(usesAsyncContextFrame("v22.24.0", nodeFlags([], "--max-old-space-size=1536 --experimental-async-context-frame"))).toBe(true);
    expect(usesAsyncContextFrame("v23.11.1", nodeFlags(["--experimental-async-context-frame"], undefined))).toBe(true);
  });
});
