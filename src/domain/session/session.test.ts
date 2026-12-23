import { describe, expect, it } from "vitest";

import { decideSigning, GOOGLE_REAUTH_WINDOW_MS, isRecentSignIn, type SigningFacts } from "./session";

const facts = (overrides: Partial<SigningFacts>): SigningFacts => ({ method: "google", linked: true, authority: "granted", signerReady: true, ...overrides });

describe("decideSigning", () => {
  it("signs on the server only for a linked Google session with the authority on chain and the signer ready", () => {
    expect(decideSigning(facts({}))).toEqual({ signing: "server", signingState: "server" });
  });

  it("signs in the wallet otherwise, with the reason", () => {
    expect(decideSigning(facts({ method: "wallet" }))).toEqual({ signing: "wallet", signingState: "wallet-login" });
    expect(decideSigning(facts({ linked: false }))).toEqual({ signing: "wallet", signingState: "wallet-login" });
    expect(decideSigning(facts({ signerReady: false }))).toEqual({ signing: "wallet", signingState: "switched-off" });
    expect(decideSigning(facts({ authority: "missing" }))).toEqual({ signing: "wallet", signingState: "no-authority" });
    // The chain could not be asked: the server checks again when signing; never a wallet prompt for a granted user.
    expect(decideSigning(facts({ authority: "unknown" }))).toEqual({ signing: "server", signingState: "unknown" });
    // A wallet login never signs on the server, even with the authority granted and the signer ready.
    expect(decideSigning(facts({ method: "wallet", authority: "granted", signerReady: true })).signing).toBe("wallet");
  });
});

describe("isRecentSignIn", () => {
  it("is true within the re-authentication window only", () => {
    const t0 = new Date("2026-12-22T10:00:00Z");
    expect(isRecentSignIn(t0, new Date(t0.getTime() + GOOGLE_REAUTH_WINDOW_MS))).toBe(true);
    expect(isRecentSignIn(t0, new Date(t0.getTime() + GOOGLE_REAUTH_WINDOW_MS + 1))).toBe(false);
  });
});
