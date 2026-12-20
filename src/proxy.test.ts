import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";

import { LOGIN_REQUIRED_PATHS } from "@/config/routes";

import { config, proxy } from "./proxy";

describe("proxy", () => {
  it("runs on exactly the pages that need login (the matcher must be literal for Next.js)", () => {
    expect([...config.matcher].sort()).toEqual([...LOGIN_REQUIRED_PATHS].sort());
  });

  it("sends a visitor without a session cookie to login, with the way back", () => {
    const response = proxy(new NextRequest("http://localhost:3400/notifications?tab=all"));
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("http://localhost:3400/login?next=%2Fnotifications%3Ftab%3Dall");
  });

  it("lets a request with a session cookie through (the page still checks the session itself)", () => {
    for (const cookie of ["session=abc", "__Host-session=abc"]) {
      const response = proxy(new NextRequest("http://localhost:3400/submit", { headers: { cookie } }));
      expect(response.headers.get("location")).toBeNull();
    }
  });
});
