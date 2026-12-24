import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { generateTestKey, type TestKey } from "@/server/hive-crypto/testing";
import { createFakeDb, createFakeRequest, type FakeDb } from "@/test/fake-db";

import type { PostingAuthority } from "./challenge";

/**
 * The challenge and the session lifecycle against an in-memory database, a fake cookie jar and fake
 * on-chain authorities. Keypairs are generated per test run; nothing touches the network.
 */

const state = vi.hoisted(() => ({
  db: null as unknown as FakeDb,
  request: null as unknown as ReturnType<typeof import("@/test/fake-db").createFakeRequest>,
  authorities: new Map<string, PostingAuthority>(),
}));

vi.mock("@/server/db", () => ({ getDb: () => state.db, isDbConfigured: () => true }));
vi.mock("@/domain/account-creation/account-creation.data", () => ({ isCustodialAccount: async () => false, hasQueuedRequest: async () => false, isCreationOffered: () => false }));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/headers", () => ({
  cookies: () => state.request.cookies(),
  headers: () => state.request.headers(),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));
vi.mock("@/domain/user/user.data", () => ({
  getPostingAuthority: async (account: string) => state.authorities.get(account) ?? null,
}));

const { issueChallenge, verifyChallenge, hashToken } = await import("./challenge.data");
const { authorizeAction, createWalletSession, endAllSessions, endSession, getSession, verifySession } = await import(
  "./session.data"
);
const { challengeMessage } = await import("./challenge");

const T0 = new Date("2026-12-20T10:00:00.000Z");
const ORIGIN_HEADERS = { host: "localhost:3400", origin: "http://localhost:3400" };

let alice: TestKey;
let bob: TestKey;

const singleKey = (key: TestKey): PostingAuthority => ({ weightThreshold: 1, keyAuths: [[key.publicKey, 1]], accountAuths: [] });

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T0);
  state.db = createFakeDb();
  state.request = createFakeRequest(ORIGIN_HEADERS);
  alice = generateTestKey();
  bob = generateTestKey();
  state.authorities = new Map([
    ["alice", singleKey(alice)],
    ["bob", singleKey(bob)],
  ]);
});

afterEach(() => vi.useRealTimers());

/** Issues a login challenge for `account` and returns the text to sign. */
async function issue(account = "alice") {
  const issued = await issueChallenge("login", account);
  if (!issued.ok) throw new Error(issued.error);
  return issued.message;
}

describe("issueChallenge", () => {
  it("refuses invalid names, unknown accounts and accounts no single key can sign for", async () => {
    expect(await issueChallenge("login", "Not A Name")).toEqual({ ok: false, error: "invalid-account" });
    expect(await issueChallenge("login", "nobody")).toEqual({ ok: false, error: "account-not-found" });

    state.authorities.set("multisig", {
      weightThreshold: 2,
      keyAuths: [
        [alice.publicKey, 1],
        [bob.publicKey, 1],
      ],
      accountAuths: [],
    });
    state.authorities.set("delegated", { weightThreshold: 1, keyAuths: [], accountAuths: [["someapp", 1]] });
    expect(await issueChallenge("login", "multisig")).toEqual({ ok: false, error: "unsupported-authority" });
    expect(await issueChallenge("login", "delegated")).toEqual({ ok: false, error: "unsupported-authority" });
    expect(state.db.authChallenge.rows).toHaveLength(0);
  });

  it("stores only the hash of the binding token, sets an http-only strict cookie and returns the full text", async () => {
    const message = await issue();
    const cookie = state.request.jar.get("challenge");
    expect(cookie?.options).toMatchObject({ httpOnly: true, sameSite: "strict", path: "/", maxAge: 300 });
    const [row] = state.db.authChallenge.rows;
    expect(row.id).toBe(hashToken(cookie!.value));
    expect(row.id).not.toBe(cookie!.value);
    expect(message).toContain("as @alice");
    expect(message).toContain("Domain: localhost:3400");
    expect(message).toContain("Purpose: login");
    expect(message).toContain(`Nonce: ${String(row.nonce)}`);
    expect(message).toContain("Expires: 2026-12-20T10:05:00.000Z");
  });
});

describe("verifyChallenge", () => {
  it("accepts a signature by the account's posting key and spends the challenge", async () => {
    const message = await issue();
    expect(await verifyChallenge("login", alice.sign(message))).toEqual({ ok: true, account: "alice", publicKey: alice.publicKey });
    expect(state.request.jar.has("challenge")).toBe(false);
  });

  it("refuses a signature by another key (wrong key or wrong account)", async () => {
    const message = await issue("alice");
    expect(await verifyChallenge("login", bob.sign(message))).toEqual({ ok: false, error: "bad-signature" });
  });

  it("refuses a signature over a tampered text", async () => {
    const message = await issue();
    const tampered = message.replace("Purpose: login", "Purpose: link");
    expect(await verifyChallenge("login", alice.sign(tampered))).toEqual({ ok: false, error: "bad-signature" });
  });

  it("refuses malformed signatures", async () => {
    await issue();
    expect(await verifyChallenge("login", "not-a-signature")).toEqual({ ok: false, error: "bad-signature" });
  });

  it("refuses an expired challenge", async () => {
    const message = await issue();
    vi.setSystemTime(new Date(T0.getTime() + 5 * 60_000 + 1));
    expect(await verifyChallenge("login", alice.sign(message))).toEqual({ ok: false, error: "expired" });
  });

  it("refuses a replay: the same cookie and signature a second time", async () => {
    const message = await issue();
    const token = state.request.jar.get("challenge")!.value;
    const signature = alice.sign(message);
    expect((await verifyChallenge("login", signature)).ok).toBe(true);
    state.request.jar.set("challenge", { value: token });
    expect(await verifyChallenge("login", signature)).toEqual({ ok: false, error: "used" });
  });

  it("a failed attempt spends the challenge too (no guessing against one challenge)", async () => {
    const message = await issue();
    const token = state.request.jar.get("challenge")!.value;
    expect((await verifyChallenge("login", bob.sign(message))).ok).toBe(false);
    state.request.jar.set("challenge", { value: token });
    expect(await verifyChallenge("login", alice.sign(message))).toEqual({ ok: false, error: "used" });
  });

  it("refuses a challenge issued for another purpose", async () => {
    const token = "link-token";
    const record = {
      id: hashToken(token),
      purpose: "link",
      account: "alice",
      nonce: "n",
      domain: "localhost:3400",
      issuedAt: T0,
      expiresAt: new Date(T0.getTime() + 60_000),
    };
    await state.db.authChallenge.create({ data: record });
    state.request.jar.set("challenge", { value: token });
    const signature = alice.sign(challengeMessage({ ...record, purpose: "login" }));
    expect(await verifyChallenge("login", signature)).toEqual({ ok: false, error: "wrong-purpose" });
  });

  it("refuses a challenge bound to another subject", async () => {
    const issued = await issueChallenge("login", "alice", { subject: "session-a" });
    if (!issued.ok) throw new Error(issued.error);
    expect(await verifyChallenge("login", alice.sign(issued.message), { subject: "session-b" })).toEqual({
      ok: false,
      error: "wrong-subject",
    });
  });

  it("refuses without the binding cookie (another browser)", async () => {
    const message = await issue();
    state.request.jar.delete("challenge");
    expect(await verifyChallenge("login", alice.sign(message))).toEqual({ ok: false, error: "no-challenge" });
  });

  it("checks the authority at verification time: a key removed since issue no longer works", async () => {
    const message = await issue();
    state.authorities.set("alice", singleKey(bob));
    expect(await verifyChallenge("login", alice.sign(message))).toEqual({ ok: false, error: "bad-signature" });
  });

  it("refuses a key that is in the authority but too light alone (multi-sig changed after issue)", async () => {
    const message = await issue();
    state.authorities.set("alice", {
      weightThreshold: 2,
      keyAuths: [
        [alice.publicKey, 1],
        [bob.publicKey, 2],
      ],
      accountAuths: [],
    });
    expect(await verifyChallenge("login", alice.sign(message))).toEqual({ ok: false, error: "insufficient-weight" });
  });
});

describe("session lifecycle", () => {
  it("creates a session with a hashed id and a secure-by-default cookie, and reads it back as a DTO", async () => {
    const session = await createWalletSession("alice", "keychain");
    expect(session).toEqual({
      account: "alice",
      user: expect.objectContaining({ name: "alice", profileUrl: "/@alice" }),
      method: "wallet",
      signing: "wallet",
      signingState: "wallet-login",
      provider: "keychain",
      custodial: false,
    });
    const cookie = state.request.jar.get("session")!;
    expect(cookie.options).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/" });
    expect(state.db.session.rows[0].id).toBe(hashToken(cookie.value));
    expect(await getSession()).toEqual(session);
  });

  it("has no session without a cookie, with an unknown token, or after expiry", async () => {
    expect(await getSession()).toBeNull();
    state.request.jar.set("session", { value: "forged" });
    expect(await getSession()).toBeNull();

    await createWalletSession("alice", "keychain");
    vi.setSystemTime(new Date(T0.getTime() + 31 * 86_400_000));
    expect(await getSession()).toBeNull();
  });

  it("a new login replaces this browser's previous session (fresh token)", async () => {
    await createWalletSession("alice", "keychain");
    const first = state.request.jar.get("session")!.value;
    await createWalletSession("bob", "hiveauth");
    expect(state.request.jar.get("session")!.value).not.toBe(first);
    expect(state.db.session.rows.map((row) => row.account)).toEqual(["bob"]);
  });

  it("verifySession redirects to the login page when logged out", async () => {
    await expect(verifySession("/notifications")).rejects.toThrow("redirect:/login?next=%2Fnotifications");
  });

  it("rotates the token after a day of use, honouring the old one only for the grace period", async () => {
    await createWalletSession("alice", "keychain");
    const oldToken = state.request.jar.get("session")!.value;

    vi.setSystemTime(new Date(T0.getTime() + 86_400_000 + 1));
    const auth = await authorizeAction();
    expect(auth.ok).toBe(true);
    const newToken = state.request.jar.get("session")!.value;
    expect(newToken).not.toBe(oldToken);
    expect(state.db.session.rows[0]).toMatchObject({ id: hashToken(newToken), previousId: hashToken(oldToken) });

    state.request.jar.set("session", { value: oldToken });
    expect((await getSession())?.account).toBe("alice");
    vi.advanceTimersByTime(61_000);
    expect(await getSession()).toBeNull();
    state.request.jar.set("session", { value: newToken });
    expect((await getSession())?.account).toBe("alice");
  });

  it("logout ends this session only; logout everywhere ends every session of the account", async () => {
    await createWalletSession("alice", "keychain");
    await state.db.session.create({
      data: { id: "other-device", account: "alice", method: "wallet", signing: "wallet", createdAt: T0, rotatedAt: T0, expiresAt: new Date(T0.getTime() + 86_400_000) },
    });
    await endSession();
    expect(state.request.jar.has("session")).toBe(false);
    expect(state.db.session.rows.map((row) => row.id)).toEqual(["other-device"]);

    await createWalletSession("alice", "keychain");
    expect(await endAllSessions({ account: "alice" })).toBe(2);
    expect(state.db.session.rows).toHaveLength(0);
  });
});

describe("authorizeAction (the guard of every Server Action)", () => {
  it("refuses a cross-origin request even with a valid session", async () => {
    await createWalletSession("alice", "keychain");
    state.request.headerMap.set("origin", "https://evil.example");
    expect(await authorizeAction()).toEqual({ ok: false, error: "forbidden-origin" });
    state.request.headerMap.delete("origin");
    expect(await authorizeAction()).toEqual({ ok: false, error: "forbidden-origin" });
  });

  it("refuses without a session, and returns the session's account otherwise", async () => {
    expect(await authorizeAction()).toEqual({ ok: false, error: "not-logged-in" });
    await createWalletSession("alice", "keychain");
    const auth = await authorizeAction();
    expect(auth.ok && auth.session.account).toBe("alice");
  });
});
