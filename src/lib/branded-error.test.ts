import { describe, expect, it } from "vitest";

import { brandErrorClass } from "./branded-error";

describe("brandErrorClass", () => {
  it("recognises an instance of another copy of the same class (another bundle)", () => {
    const make = () => {
      class GatewayError extends Error {}
      brandErrorClass(GatewayError, "GatewayError");
      return GatewayError;
    };
    const [AppCopy, ProxyCopy] = [make(), make()];
    expect(new ProxyCopy("x")).toBeInstanceOf(AppCopy);
    expect(new Error("x") instanceof AppCopy).toBe(false);
    expect((null as unknown as object) instanceof AppCopy).toBe(false);
  });
});
