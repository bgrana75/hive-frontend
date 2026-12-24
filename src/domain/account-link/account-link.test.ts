import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { PostingAuthority } from "@/domain/session/challenge";
import { generateTestKey, type TestKey } from "@/server/hive-crypto/testing";
import { createFakeDb, createFakeRequest, FakeUniqueViolation, type FakeDb } from "@/test/fake-db";

/**
 * Google sign-in sessions, linking and unlinking, end to end through the real DAL and Server
 * Actions against an in-memory database, a fake cookie jar and generated keys: the one-to-one rules
 * and their refusals, the "link" challenge (purpose and subject), re-authentication, session
 * rotation, and that unlinking ends server signing on every device at once.
 */

const state = vi.hoisted(() => ({
  db: null as unknown as FakeDb,
  request: null as unknown as ReturnType<typeof import("@/test/fake-db").createFakeRequest>,
  authorities: new Map<string, PostingAuthority>(),
  appAuthority: "granted" as "granted" | "missing",
  signerReady: true,
  limited: false,
  invalidated: [] as string[],
  custodial: new Set<string>(),
  queued: new Set<string>(),
}));

vi.mock("@/server/db", () => ({ getDb: () => state.db, isDbConfigured: () => true }));
vi.mock("@/domain/account-creation/account-creation.data", () => ({ isCustodialAccount: async (account: string) => state.custodial.has(account), hasQueuedRequest: async (sub: string, email: string) => state.queued.has(sub) || state.queued.has(email), isCreationOffered: () => false }));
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
vi.mock("@/domain/app-authority/app-authority.data", () => ({
  getAppAuthorityStatus: async () => state.appAuthority,
  invalidateAppAuthority: (account: string) => void state.invalidated.push(account),
}));
vi.mock("@/domain/signing/signing.data", () => ({ isServerSigningReady: () => state.signerReady }));
vi.mock("@/domain/rate-limit/rate-limit.data", () => ({
  hitRateLimit: async () => (state.limited ? { allowed: false, retryAfterSeconds: 60 } : { allowed: true }),
}));

const { recordGoogleSignIn, linkAccount } = await import("./account-link.data");
const { startLink, completeLink, unlink } = await import("./account-link.actions");
const { createGoogleSession, createWalletSession, endAllSessions, getSession, getViewer, authorizeGoogleAction, currentSessionOwner } = await import(
  "@/domain/session/session.data"
);
const { issueChallenge, verifyChallenge } = await import("@/domain/session/challenge.data");

const T0 = new Date("2026-12-22T10:00:00.000Z");
const ORIGIN_HEADERS = { host: "localhost:3400", origin: "http://localhost:3400" };
const SUB = "google-sub-1";
const OTHER_SUB = "google-sub-2";

let alice: TestKey;
let bob: TestKey;
const singleKey = (key: TestKey): PostingAuthority => ({ weightThreshold: 1, keyAuths: [[key.publicKey, 1]], accountAuths: [] });

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T0);
  state.db = createFakeDb();
  state.request = createFakeRequest(ORIGIN_HEADERS);
  state.appAuthority = "granted";
  state.signerReady = true;
  state.limited = false;
  state.invalidated = [];
  state.custodial = new Set();
  state.queued = new Set();
  alice = generateTestKey();
  bob = generateTestKey();
  state.authorities = new Map([
    ["alice", singleKey(alice)],
    ["bob", singleKey(bob)],
  ]);
});

afterEach(() => vi.useRealTimers());

/** A verified Google sign-in in this browser (what the OAuth callback does). */
async function signInWithGoogle(sub = SUB, email = "Alice.Smith+hive@gmail.com") {
  await recordGoogleSignIn({ sub, email });
  await createGoogleSession(sub);
}

/** The whole link flow for the signed-in Google account, signing with `key`. */
async function link(account: string, key: TestKey) {
  const started = await startLink({ account });
  if (!started.success) return started;
  return completeLink({ signature: key.sign(started.data.message) });
}

/** A second browser: a fresh cookie jar, same headers. */
function switchBrowser() {
  const other = createFakeRequest(ORIGIN_HEADERS);
  const previous = state.request;
  state.request = other;
  return () => void (state.request = previous);
}

describe("Google sign-in without a link", () => {
  it("is a limited state: a viewer with the email, but no Hive session", async () => {
    await signInWithGoogle();
    expect(await getSession()).toBeNull();
    expect(await getViewer()).toMatchObject({ session: null, google: { email: "Alice.Smith+hive@gmail.com", account: null } });
    const [identity] = state.db.googleIdentity.rows;
    expect(identity.emailNormalised).toBe("alicesmith@gmail.com");
    const [row] = state.db.session.rows;
    expect(row).toMatchObject({ method: "google", googleSub: SUB, account: null });
  });

  it("refreshes the identity on a later sign-in, without duplicating it", async () => {
    await signInWithGoogle(SUB, "alice@gmail.com");
    await recordGoogleSignIn({ sub: SUB, email: "alice.new@gmail.com" });
    expect(state.db.googleIdentity.rows).toHaveLength(1);
    expect(state.db.googleIdentity.rows[0].emailNormalised).toBe("alicenew@gmail.com");
  });
});

describe("linking", () => {
  it("links after a signed 'link' challenge bound to this Google account, and rotates the session", async () => {
    await signInWithGoogle();
    const before = state.db.session.rows[0].id;
    expect(await link("alice", alice)).toEqual({ success: true, data: { account: "alice" } });
    expect(state.db.accountLink.rows).toEqual([expect.objectContaining({ googleSub: SUB, account: "alice", emailNormalised: "alicesmith@gmail.com" })]);
    expect(state.db.session.rows[0].id).not.toBe(before);
    expect(state.db.session.rows[0].previousId).toBe(before);
    expect(state.invalidated).toEqual(["alice"]);
    expect(await getSession()).toMatchObject({ account: "alice", method: "google", signing: "server", signingState: "server" });
  });

  it("the link challenge says what it is for and cannot be used as a login or by another Google account", async () => {
    await signInWithGoogle();
    const started = await startLink({ account: "alice" });
    if (!started.success) throw new Error(started.error);
    expect(started.data.message).toContain("asks you to link @alice to your Google sign-in");
    expect(started.data.message).toContain("Purpose: link");
    const signature = alice.sign(started.data.message);
    expect(await verifyChallenge("login", signature)).toEqual({ ok: false, error: "wrong-purpose" });

    const again = await issueChallenge("link", "alice", { subject: `google:${SUB}` });
    if (!again.ok) throw new Error(again.error);
    expect(await verifyChallenge("link", alice.sign(again.message), { subject: `google:${OTHER_SUB}` })).toEqual({ ok: false, error: "wrong-subject" });
  });

  it("refuses a signature by another account's key, and a challenge used twice", async () => {
    await signInWithGoogle();
    expect(await link("alice", bob)).toEqual({ success: false, error: "bad-signature" });
    const started = await startLink({ account: "alice" });
    if (!started.success) throw new Error(started.error);
    const signature = alice.sign(started.data.message);
    expect((await completeLink({ signature })).success).toBe(true);
    expect(await completeLink({ signature })).toMatchObject({ success: false });
  });

  it("refuses a second link for the same Google account", async () => {
    await signInWithGoogle();
    await link("alice", alice);
    expect(await startLink({ account: "bob" })).toEqual({ success: false, error: "google-already-linked" });
    expect(await linkAccount(SUB, "bob")).toEqual({ ok: false, error: "google-already-linked" });
  });

  it("refuses an account linked to another Google account, only after the proof", async () => {
    await signInWithGoogle(OTHER_SUB, "someone@example.com");
    await link("alice", alice);
    switchBrowser();
    await signInWithGoogle(SUB, "alice@example.com");
    // Starting reveals nothing about alice's link…
    const started = await startLink({ account: "alice" });
    expect(started.success).toBe(true);
    // …the refusal comes only with a valid signature by alice's key.
    if (!started.success) throw new Error(started.error);
    expect(await completeLink({ signature: alice.sign(started.data.message) })).toEqual({ success: false, error: "account-linked-elsewhere" });
  });

  it("refuses a Google account whose email is an alias of one already linked", async () => {
    await signInWithGoogle(OTHER_SUB, "a.l.i.c.e@googlemail.com");
    await link("alice", alice);
    switchBrowser();
    await signInWithGoogle(SUB, "alice+second@gmail.com");
    expect(await startLink({ account: "bob" })).toEqual({ success: false, error: "email-alias-in-use" });
  });

  it("explains a constraint hit in a race with the same rule", async () => {
    await recordGoogleSignIn({ sub: SUB, email: "alice@example.com" });
    await recordGoogleSignIn({ sub: OTHER_SUB, email: "other@example.com" });
    const create = state.db.accountLink.create;
    // The other link lands between our check and our insert.
    state.db.accountLink.create = async (args) => {
      state.db.accountLink.create = create;
      await create({ data: { googleSub: OTHER_SUB, account: "alice", emailNormalised: "other@example.com" } });
      return create(args);
    };
    expect(await linkAccount(SUB, "alice")).toEqual({ ok: false, error: "account-linked-elsewhere" });
    await expect(state.db.accountLink.create({ data: { googleSub: "x", account: "alice", emailNormalised: "x@example.com" } })).rejects.toBeInstanceOf(
      FakeUniqueViolation,
    );
  });

  it("needs a recent Google sign-in, a Google session and the same origin", async () => {
    await signInWithGoogle();
    vi.setSystemTime(new Date(T0.getTime() + 11 * 60_000));
    expect(await startLink({ account: "alice" })).toEqual({ success: false, error: "reauth-required" });
    expect(await unlink()).toEqual({ success: false, error: "reauth-required" });

    switchBrowser();
    await createWalletSession("alice", "keychain");
    expect(await startLink({ account: "alice" })).toEqual({ success: false, error: "not-google" });
    state.request.headerMap.set("origin", "https://evil.example");
    expect(await startLink({ account: "alice" })).toEqual({ success: false, error: "forbidden-origin" });
  });

  it("is rate-limited", async () => {
    await signInWithGoogle();
    state.limited = true;
    expect(await startLink({ account: "alice" })).toEqual({ success: false, error: "rate-limited" });
  });
});

describe("signing mode of a linked Google session", () => {
  it("is the server only with the authority on chain and the signer ready; otherwise the wallet", async () => {
    await signInWithGoogle();
    await link("alice", alice);
    expect((await getSession())?.signing).toBe("server");

    state.appAuthority = "missing";
    switchBrowser();
    await signInWithGoogle();
    expect(await getSession()).toMatchObject({ signing: "wallet", signingState: "no-authority" });

    state.appAuthority = "granted";
    state.signerReady = false;
    switchBrowser();
    await signInWithGoogle();
    expect(await getSession()).toMatchObject({ signing: "wallet", signingState: "switched-off" });
  });

  it("a wallet session of the same account is the same user, signed by the wallet", async () => {
    await signInWithGoogle();
    await link("alice", alice);
    switchBrowser();
    const wallet = await createWalletSession("alice", "keychain");
    expect(wallet).toMatchObject({ account: "alice", method: "wallet", signing: "wallet" });
  });
});

describe("unlinking", () => {
  it("ends the pairing on every device at once and says whether the authority is still on chain", async () => {
    await signInWithGoogle();
    await link("alice", alice);
    const restore = switchBrowser();
    await signInWithGoogle();
    expect((await getSession())?.account).toBe("alice");
    restore();

    const before = state.db.session.rows.find((row) => row.googleSub === SUB)?.id;
    expect(await unlink()).toEqual({ success: true, data: { account: "alice", authority: "granted" } });
    expect(state.db.accountLink.rows).toHaveLength(0);
    expect(await getSession()).toBeNull();
    expect(state.db.session.rows.map((row) => row.id)).not.toContain(before);
    // The other browser's Google session no longer acts for alice either.
    switchBrowser();
    await signInWithGoogle();
    expect(await getSession()).toBeNull();
  });

  it("then allows linking another account", async () => {
    await signInWithGoogle();
    await link("alice", alice);
    await unlink();
    expect(await link("bob", bob)).toEqual({ success: true, data: { account: "bob" } });
  });
});

describe("account creation guards (docs/AUTH.md §10)", () => {
  it("refuses linking while this Google account waits for a new account, at both steps", async () => {
    await signInWithGoogle();
    state.queued.add(SUB);
    expect(await startLink({ account: "alice" })).toEqual({ success: false, error: "creation-pending" });
    state.queued.delete(SUB);
    const started = await startLink({ account: "alice" });
    if (!started.success) throw new Error("start failed");
    state.queued.add(SUB);
    expect(await completeLink({ signature: alice.sign(started.data.message) })).toEqual({ success: false, error: "creation-pending" });
    expect(state.db.accountLink.rows).toHaveLength(0);
  });

  it("refuses linking while another address of the same mailbox waits (checked by the email)", async () => {
    await signInWithGoogle(SUB, "alice@gmail.com");
    state.queued.add("alice@gmail.com");
    expect(await startLink({ account: "alice" })).toEqual({ success: false, error: "creation-pending" });
  });

  it("refuses unlinking an account whose keys the site holds", async () => {
    await signInWithGoogle();
    await link("alice", alice);
    state.custodial.add("alice");
    expect(await unlink()).toEqual({ success: false, error: "custodial" });
    expect(state.db.accountLink.rows).toHaveLength(1);
  });
});

describe("log out on all devices", () => {
  it("ends the wallet sessions of the account and the sessions of the Google account linked to it", async () => {
    await signInWithGoogle();
    await link("alice", alice);
    const restore = switchBrowser();
    await createWalletSession("alice", "keychain");
    switchBrowser();
    await createWalletSession("bob", "keychain");
    restore();
    const owner = await currentSessionOwner();
    expect(owner).toEqual({ account: "alice", googleSub: SUB });
    expect(await endAllSessions(owner!)).toBe(2);
    expect(state.db.session.rows.map((row) => row.account)).toEqual(["bob"]);
  });

  it("for a Google sign-in without a link, ends that Google account's sessions", async () => {
    await signInWithGoogle();
    switchBrowser();
    await signInWithGoogle();
    expect(await endAllSessions({ account: null, googleSub: SUB })).toBe(2);
  });
});

describe("authorizeGoogleAction", () => {
  it("gives the Google context with the current link and the re-authentication window", async () => {
    await signInWithGoogle();
    expect(await authorizeGoogleAction()).toEqual({
      ok: true,
      google: { sub: SUB, email: "Alice.Smith+hive@gmail.com", account: null, recentSignIn: true },
    });
    vi.setSystemTime(new Date(T0.getTime() + 10 * 60_000 + 1));
    expect(await authorizeGoogleAction()).toMatchObject({ ok: true, google: { recentSignIn: false } });
  });
});
