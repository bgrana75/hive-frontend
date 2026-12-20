import { describe, expect, it } from "vitest";

import { chainErrorFrom } from "./errors";

describe("chainErrorFrom", () => {
  it("maps Aioha's codes", () => {
    expect(chainErrorFrom({ errorCode: 4001, error: "x" })).toBe("cancelled");
    expect(chainErrorFrom({ errorCode: 4002, error: "x" })).toBe("timeout");
    expect(chainErrorFrom({ errorCode: 5001, error: "x" })).toBe("not-installed");
    expect(chainErrorFrom({ errorCode: 5900, error: "x" })).toBe("not-installed");
    expect(chainErrorFrom({ errorCode: 5901, error: "x" })).toBe("wrong-account");
    expect(chainErrorFrom({ errorCode: 4900, error: "Not logged in" })).toBe("not-connected");
    expect(chainErrorFrom({ errorCode: 4200, error: "Not implemented" })).toBe("unsupported");
    expect(chainErrorFrom({ errorCode: 5000, error: "boom" })).toBe("failed");
  });

  it("recognises Keychain's and HiveAuth's messages when there is no code", () => {
    expect(chainErrorFrom({ error: "Request was canceled by the user." })).toBe("cancelled");
    expect(chainErrorFrom({ error: "HiveAuth authentication request rejected" })).toBe("cancelled");
    expect(chainErrorFrom({ error: "HiveAuth authentication request expired" })).toBe("timeout");
    expect(chainErrorFrom({ error: "Keychain extension is not installed" })).toBe("not-installed");
    expect(chainErrorFrom({})).toBe("failed");
  });
});
