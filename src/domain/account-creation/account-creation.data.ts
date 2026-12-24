import "server-only";

import { z } from "zod";

import { env } from "@/config/env";
import { SITE } from "@/config/site";
import { canStartLink, linkAccount } from "@/domain/account-link/account-link.data";
import { emptyQueryStats, type StreamResult } from "@/domain/ingest/ingest";
import { hitRateLimit } from "@/domain/rate-limit/rate-limit.data";
import { isUniqueViolation } from "@/lib/db-errors";
import {
  accountCreator,
  CreatorError,
  custodyReady,
  emailFingerprint,
  emailFingerprintReady,
  prepareNewAccountKeys,
  verifySealedOwnerKey,
  type AccountPublicKeys,
} from "@/server/account-creator";
import { getDb, isDbConfigured } from "@/server/db";
import { hiveRpc } from "@/server/hive-rpc";
import { createLogger } from "@/server/logger";

import {
  creationEmailKey,
  creationRefusal,
  expectedWait,
  HOLDING_STATES,
  isRequestState,
  QUEUED_STATES,
  type CreationRefusal,
  type CreationStatus,
  type FailureReason,
  type NameAvailability,
  type RequestState,
} from "./account-creation";
import { createAccountOperation } from "./account-creation-operation";
import { checkNewAccountName } from "./account-name-policy";
import { nextStep, type ChainAccount, type Step } from "./creation-machine";

/**
 * The account creation DAL (docs/AUTH.md §10): requests, the queue, the job step that creates
 * accounts one at a time, custody status, and the Google ↔ Hive link of a created account.
 *
 * The ingest job imports this file (`processCreationQueue`), so it must never import
 * session.data.ts; the Server Actions (`account-creation.actions.ts`) pass the Google identity in.
 *
 * Privacy: requests, the link and custody status are personal data, read here only for their own
 * Google user. Logs carry request ids, states and stable codes: never names with emails, never
 * keys, signatures, email text or IPs.
 */

const log = createLogger("account-creation");

/** A job run owns a request this long; a crashed run's lease simply expires. */
const LEASE_MS = 3 * 60_000;
/** After a broadcast, how long the job waits in the same run for the chain to show the account. */
const CONFIRM_POLL_MS = 3_000;
const CONFIRM_POLLS = 8;
/** Steps one request may take in one run (a full creation is about six). */
const MAX_STEPS_PER_RUN = 12;

// ---------------------------------------------------------------------------------------------
// Chain reads

const authoritySchema = z.object({
  weight_threshold: z.number().int(),
  account_auths: z.array(z.tuple([z.string(), z.number().int()])),
  key_auths: z.array(z.tuple([z.string(), z.number().int()])),
});
const chainAccountSchema = z.array(
  z.object({ name: z.string(), owner: authoritySchema, active: authoritySchema, posting: authoritySchema, memo_key: z.string() }),
);
type ChainAuthorityRow = z.infer<typeof authoritySchema>;

const isSingleKey = (authority: ChainAuthorityRow, key: string, accountAuth: string | null) =>
  authority.weight_threshold === 1 &&
  authority.key_auths.length === 1 &&
  authority.key_auths[0][0] === key &&
  authority.key_auths[0][1] === 1 &&
  (accountAuth === null
    ? authority.account_auths.length === 0
    : authority.account_auths.length === 1 && authority.account_auths[0][0] === accountAuth && authority.account_auths[0][1] === 1);

/**
 * The account `name` on chain compared with the keys we generated for it: absent, ours (exactly
 * our four keys, with the app account in posting), other, or unknown (no node answered).
 */
async function readChainAccount(name: string, keys: AccountPublicKeys | null): Promise<ChainAccount> {
  try {
    const [found] = await hiveRpc.call("condenser_api.get_accounts", [[name]], chainAccountSchema, { timeoutMs: 6_000 });
    if (!found || found.name !== name) return "absent";
    if (!keys) return "other";
    const ours =
      isSingleKey(found.owner, keys.owner, null) &&
      isSingleKey(found.active, keys.active, null) &&
      isSingleKey(found.posting, keys.posting, SITE.appAccount) &&
      found.memo_key === keys.memo;
    return ours ? "ours" : "other";
  } catch {
    return "unknown";
  }
}

async function readTokens(): Promise<number | null> {
  return accountCreator.tokenBalance().catch(() => null);
}

// ---------------------------------------------------------------------------------------------
// Availability, eligibility, status (Server Actions call these for their own Google user)

/**
 * Whether this site offers account creation now: the kill switch on, the active key set and not
 * known to be wrong, the custody secrets set, and a database. Does not ask the chain.
 */
export function isCreationOffered(): boolean {
  if (!env.ACCOUNT_CREATION_ENABLED || !isDbConfigured() || !custodyReady()) return false;
  const status = accountCreator.status();
  return status === "ready" || status === "unchecked";
}

/** The Google user a creation call is about (from the session, never from the browser). */
export interface CreationRequester {
  sub: string;
  email: string;
  /** The currently linked Hive account, or null. */
  account: string | null;
}

const holding = { in: [...HOLDING_STATES] };
const queued = { in: [...QUEUED_STATES] };

/** The keyed fingerprint of the requester's mailbox, or null when it is not Gmail. */
function mailboxKey(email: string): string | null {
  const normalised = creationEmailKey(email);
  return normalised === null ? null : emailFingerprint(normalised);
}

async function eligibility(requester: CreationRequester): Promise<CreationRefusal | null> {
  if (!isCreationOffered()) return "switched-off";
  const db = getDb();
  const key = mailboxKey(requester.email);
  const [bySub, byMailbox, linkBlocked] = await Promise.all([
    db.accountCreationRequest.findFirst({ where: { googleSub: requester.sub, state: holding }, select: { id: true } }),
    key ? db.accountCreationRequest.findFirst({ where: { emailKey: key, state: holding }, select: { id: true } }) : null,
    canStartLink(requester.sub),
  ]);
  return creationRefusal({
    offered: true,
    email: requester.email,
    // A link of its own, or an alias of the mailbox linked by another Google account, both count.
    linkedAccount: requester.account ?? (linkBlocked === "google-already-linked" || linkBlocked === "email-alias-in-use" ? "linked" : null),
    subHasRequest: Boolean(bySub),
    mailboxHasRequest: Boolean(byMailbox),
  });
}

/** 1-based place in the queue of request `id` (requests waiting or creating with a smaller or equal id). */
async function positionOf(id: bigint): Promise<number> {
  return getDb().accountCreationRequest.count({ where: { state: queued, id: { lte: id } } });
}

const failureOf = (reason: string | null): FailureReason => (reason === "name-taken" ? "name-taken" : "broadcast-failed");

/** What the requester sees about their own request: queued with position and wait, created, failed, or whether they may ask. */
export async function getCreationStatus(requester: CreationRequester): Promise<CreationStatus> {
  const db = getDb();
  const latest = await db.accountCreationRequest.findFirst({
    where: { googleSub: requester.sub, state: { not: "cancelled" } },
    orderBy: { id: "desc" },
  });
  if (latest && (latest.state === "waiting" || latest.state === "creating")) {
    const [position, tokens] = await Promise.all([positionOf(latest.id), readTokens()]);
    return {
      kind: "queued",
      account: latest.account,
      state: latest.state,
      position,
      wait: expectedWait(position, tokens, env.ACCOUNT_CREATION_TOKENS_PER_DAY),
      requestedAt: latest.requestedAt.toISOString(),
    };
  }
  if (latest?.state === "created") {
    if (!latest.linkedAt) await linkCreated(latest);
    return { kind: "created", account: latest.account };
  }
  const refusal = await eligibility(requester);
  if (latest?.state === "failed" && refusal === null) return { kind: "failed", account: latest.account, reason: failureOf(latest.failureReason) };
  return refusal ? { kind: "unavailable", refusal } : { kind: "eligible" };
}

/**
 * Whether `input` can be requested as a new account now: our name policy, not held by another
 * request, and not on chain. "unknown" when the chain could not be asked.
 */
export async function checkNameAvailability(input: string): Promise<NameAvailability> {
  const checked = checkNewAccountName(input);
  if (!checked.ok) return { available: false, reason: checked.reason };
  const held = await getDb().accountCreationRequest.findFirst({ where: { account: checked.name, state: holding }, select: { id: true } });
  if (held) return { available: false, reason: "taken" };
  const chain = await readChainAccount(checked.name, null);
  if (chain === "unknown") return { available: false, reason: "unknown" };
  return chain === "absent" ? { available: true, name: checked.name } : { available: false, reason: "taken" };
}


async function audit(
  db: Pick<ReturnType<typeof getDb>, "accountCreationAudit">,
  request: { id: bigint; account: string },
  fromState: RequestState | null,
  toState: RequestState,
  event: string,
  extra: { reason?: string | null; txId?: string | null } = {},
) {
  await db.accountCreationAudit.create({
    data: { requestId: request.id, account: request.account, fromState, toState, event, reason: extra.reason ?? null, txId: extra.txId ?? null },
  });
}

/**
 * Puts the requester in the queue for `input`. Checks, in order: eligibility (offered, Gmail, no
 * link, no earlier creation for this Google account or mailbox), the per-IP and global limits, the
 * queue limit, the name. The database's partial unique indexes settle any race.
 */
export async function requestAccount(requester: CreationRequester, input: string, ip: string): Promise<{ ok: true } | { ok: false; error: CreationRefusal | "name-unavailable" | "unknown" }> {
  const refusal = await eligibility(requester);
  if (refusal) return { ok: false, error: refusal };
  for (const [bucket, subject] of [
    ["accountRequestIp", `ip:${ip}`],
    ["accountRequestGoogle", `google:${requester.sub}`],
    ["accountRequestGlobal", "all"],
  ] as const) {
    if (!(await hitRateLimit(bucket, subject)).allowed) return { ok: false, error: "rate-limited" };
  }
  const db = getDb();
  if ((await db.accountCreationRequest.count({ where: { state: queued } })) >= env.ACCOUNT_CREATION_QUEUE_LIMIT) return { ok: false, error: "queue-full" };
  const name = await checkNameAvailability(input);
  if (!name.available) return { ok: false, error: name.reason === "unknown" ? "unknown" : "name-unavailable" };
  const emailKey = mailboxKey(requester.email);
  if (!emailKey) return { ok: false, error: "not-gmail" };
  try {
    await db.$transaction(async (tx) => {
      const created = await tx.accountCreationRequest.create({ data: { googleSub: requester.sub, emailKey, account: name.name, state: "waiting" } });
      await audit(tx, created, null, "waiting", "requested");
    });
    log.info(`request queued`);
    return { ok: true };
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    // Lost a race: the same Google account, mailbox or name was just taken by another request.
    return { ok: false, error: (await eligibility(requester)) ?? "name-unavailable" };
  }
}

/** Cancels the requester's waiting request (a request already being created cannot be cancelled). */
export async function cancelRequest(sub: string): Promise<boolean> {
  const db = getDb();
  const request = await db.accountCreationRequest.findFirst({ where: { googleSub: sub, state: "waiting" } });
  if (!request) return false;
  return db.$transaction(async (tx) => {
    const { count } = await tx.accountCreationRequest.updateMany({ where: { id: request.id, state: "waiting", leaseUntil: null }, data: { state: "cancelled" } });
    if (count === 1) await audit(tx, request, "waiting", "cancelled", "cancelled");
    return count === 1;
  });
}

/**
 * Whether the Google account `sub`, or its mailbox under any alias, has a request in the queue:
 * linking an existing account waits until it ends (else the new account could not be linked when
 * it is created, and nobody could log in to it). Without the email key nothing can be queued by
 * mailbox, so only `sub` is checked.
 */
export async function hasQueuedRequest(sub: string, email: string): Promise<boolean> {
  const key = emailFingerprintReady() ? mailboxKey(email) : null;
  const where = key ? { OR: [{ googleSub: sub }, { emailKey: key }], state: queued } : { googleSub: sub, state: queued };
  return (await getDb().accountCreationRequest.findFirst({ where, select: { id: true } })) !== null;
}

// ---------------------------------------------------------------------------------------------
// Custody status (Session DTO, Settings, the wallet gate)

/**
 * Whether `account` is one the app created and still holds the keys of (not claimed): its owner
 * cannot sign money actions until they claim their keys.
 */
export async function isCustodialAccount(account: string): Promise<boolean> {
  if (!isDbConfigured()) return false;
  const row = await getDb().custodyKey.findFirst({
    where: { account, claimedAt: null, request: { state: "created" } },
    select: { requestId: true },
  });
  return row !== null;
}

// ---------------------------------------------------------------------------------------------
// The job step (src/jobs/ingest.ts, stream "account-creation")

type RequestRow = NonNullable<Awaited<ReturnType<ReturnType<typeof getDb>["accountCreationRequest"]["findFirst"]>>>;

interface StoredKeys {
  publicKeys: AccountPublicKeys;
  sealed: { keyVersion: number; nonce: Uint8Array; ciphertext: Uint8Array; authTag: Uint8Array } | null;
}

async function storedKeys(requestId: bigint): Promise<StoredKeys | null> {
  const row = await getDb().custodyKey.findUnique({ where: { requestId } });
  if (!row) return null;
  return {
    publicKeys: { owner: row.ownerPublicKey, active: row.activePublicKey, posting: row.postingPublicKey, memo: row.memoPublicKey },
    sealed:
      row.keyVersion !== null && row.nonce && row.ciphertext && row.authTag
        ? { keyVersion: row.keyVersion, nonce: row.nonce, ciphertext: row.ciphertext, authTag: row.authTag }
        : null,
  };
}

/** Moves request `id` from `from` to `to` (compare-and-set) with its audit row, in one transaction. */
async function transition(
  request: RequestRow,
  from: RequestState,
  to: RequestState,
  event: string,
  data: Record<string, unknown> = {},
  extra: { reason?: string | null; txId?: string | null } = {},
): Promise<boolean> {
  return getDb().$transaction(async (tx) => {
    const { count } = await tx.accountCreationRequest.updateMany({ where: { id: request.id, state: from }, data: { state: to, ...data } });
    if (count === 1) await audit(tx, request, from, to, event, extra);
    return count === 1;
  });
}

async function claimLease(id: bigint, now: Date): Promise<boolean> {
  const { count } = await getDb().accountCreationRequest.updateMany({
    where: { id, OR: [{ leaseUntil: null }, { leaseUntil: { lt: now } }] },
    data: { leaseUntil: new Date(now.getTime() + LEASE_MS) },
  });
  return count === 1;
}

async function releaseLease(id: bigint) {
  await getDb().accountCreationRequest.updateMany({ where: { id }, data: { leaseUntil: null } });
}

/** Creates the Google ↔ Hive link of a created account (once). A refusal is audited, never retried in a loop. */
async function linkCreated(request: RequestRow): Promise<boolean> {
  const result = await linkAccount(request.googleSub, request.account);
  const db = getDb();
  if (result.ok) {
    await db.$transaction(async (tx) => {
      const { count } = await tx.accountCreationRequest.updateMany({ where: { id: request.id, linkedAt: null }, data: { linkedAt: new Date() } });
      if (count === 1) await audit(tx, request, "created", "created", "linked");
    });
    return true;
  }
  await audit(db, request, "created", "created", "link-refused", { reason: result.error });
  log.error(`request ${request.id}: link refused (${result.error})`);
  return false;
}

/** Performs one step for `request`; returns whether to read the facts again in this run. */
async function perform(request: RequestRow, step: Step, keys: StoredKeys | null): Promise<boolean> {
  switch (step.do) {
    case "none":
    case "wait":
      return false;
    case "start":
      return transition(request, "waiting", "creating", "started");
    case "fail":
      return transition(request, request.state as RequestState, "failed", "failed", { failureReason: step.reason }, { reason: step.reason }).then(() => false);
    case "generate-keys": {
      // The owner key is sealed and self-checked inside the gateway; only ciphertext comes back.
      const { publicKeys, sealed } = prepareNewAccountKeys(request.account);
      try {
        await getDb().$transaction(async (tx) => {
          await tx.custodyKey.create({
            data: {
              requestId: request.id,
              account: request.account,
              ownerPublicKey: publicKeys.owner,
              activePublicKey: publicKeys.active,
              postingPublicKey: publicKeys.posting,
              memoPublicKey: publicKeys.memo,
              keyVersion: sealed.keyVersion,
              nonce: Buffer.from(sealed.nonce),
              ciphertext: Buffer.from(sealed.ciphertext),
              authTag: Buffer.from(sealed.authTag),
            },
          });
          await audit(tx, request, "creating", "creating", "keys-sealed");
        });
      } catch (error) {
        // Another run stored keys first: those are the request's keys; these were never used.
        if (!isUniqueViolation(error)) throw error;
      }
      return true;
    }
    case "broadcast": {
      if (!keys?.sealed || !verifySealedOwnerKey(request.account, keys.sealed, keys.publicKeys.owner)) {
        // Never broadcast keys we could not get back: the account would be created without a usable owner key.
        log.error(`request ${request.id}: stored owner key failed its self-check; not broadcasting`);
        await audit(getDb(), request, "creating", "creating", "self-check-failed");
        return false;
      }
      const recorded = await getDb().$transaction(async (tx) => {
        const { count } = await tx.accountCreationRequest.updateMany({
          where: { id: request.id, state: "creating", broadcasts: request.broadcasts },
          data: { broadcasts: request.broadcasts + 1, lastBroadcastAt: new Date() },
        });
        if (count === 1) await audit(tx, request, "creating", "creating", "broadcast");
        return count === 1;
      });
      if (!recorded) return false;
      try {
        const { txId } = await accountCreator.createAccount(createAccountOperation(SITE.appAccount, request.account, keys.publicKeys));
        await getDb().accountCreationRequest.updateMany({ where: { id: request.id }, data: { txId } });
      } catch (error) {
        if (!(error instanceof CreatorError)) throw error;
        if (error.txId) await getDb().accountCreationRequest.updateMany({ where: { id: request.id }, data: { txId: error.txId } });
        await audit(getDb(), request, "creating", "creating", "broadcast-error", { reason: error.reason ? `${error.kind}:${error.reason}` : error.kind, txId: error.txId });
        log.error(`request ${request.id}: broadcast ${error.kind}${error.reason ? ` (${error.reason})` : ""}`);
      }
      return true;
    }
    case "finish": {
      const finished = await transition(request, "creating", "created", "confirmed", { createdOnChainAt: new Date() }, { txId: request.txId });
      if (finished) {
        log.info(`request ${request.id}: created`);
        await linkCreated({ ...request, state: "created" });
      }
      return false;
    }
    case "link":
      await linkCreated(request);
      return false;
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Runs the state machine on one request until it waits or ends. Returns the last step. */
async function advance(id: bigint): Promise<Step> {
  let last: Step = { do: "none" };
  let polls = 0;
  for (let steps = 0; steps < MAX_STEPS_PER_RUN; steps += 1) {
    const request = await getDb().accountCreationRequest.findUnique({ where: { id } });
    if (!request || !isRequestState(request.state)) return last;
    const keys = await storedKeys(id);
    const [chain, tokens] = await Promise.all([readChainAccount(request.account, keys?.publicKeys ?? null), readTokens()]);
    last = nextStep({
      state: request.state,
      hasKeys: Boolean(keys?.sealed),
      broadcasts: request.broadcasts,
      lastBroadcastAt: request.lastBroadcastAt,
      chain,
      tokens,
      linked: request.linkedAt !== null,
      now: new Date(),
    });
    if (last.do === "wait" && last.reason === "broadcast-pending" && polls < CONFIRM_POLLS) {
      polls += 1;
      await sleep(CONFIRM_POLL_MS);
      continue;
    }
    if (!(await perform(request, last, keys))) return last;
  }
  return last;
}

/**
 * The queue's job step, one account at a time, strictly first come: the oldest request that is
 * creating (resumed after a crash), else the oldest waiting one. Skipped while creation is off or
 * the active key fails its check. Then created accounts whose link is missing are linked.
 */
export async function processCreationQueue(): Promise<StreamResult> {
  const result: StreamResult = { stream: "account-creation", read: 0, written: 0, hafsql: emptyQueryStats() };
  if (!env.ACCOUNT_CREATION_ENABLED) return { ...result, skipped: "ACCOUNT_CREATION_ENABLED is off" };
  if (!isDbConfigured()) return { ...result, skipped: "no database" };
  if (!custodyReady()) return { ...result, skipped: "custody secrets not configured" };
  const status = await accountCreator.checkKey();
  if (status !== "ready") return { ...result, skipped: `account creator ${status}` };

  const db = getDb();
  const head =
    (await db.accountCreationRequest.findFirst({ where: { state: "creating" }, orderBy: { id: "asc" } })) ??
    (await db.accountCreationRequest.findFirst({ where: { state: "waiting" }, orderBy: { id: "asc" } }));
  const details: Record<string, number> = {};
  if (head) {
    result.read += 1;
    const now = new Date();
    if (await claimLease(head.id, now)) {
      try {
        const last = await advance(head.id);
        details[last.do === "wait" ? `wait-${last.reason}` : last.do] = 1;
        result.written += 1;
      } finally {
        await releaseLease(head.id);
      }
    } else {
      details.leased = 1;
    }
  }

  // Created accounts whose link is missing (a crash between the two writes).
  const unlinked = await db.accountCreationRequest.findMany({ where: { state: "created", linkedAt: null }, orderBy: { id: "asc" }, take: 5 });
  for (const request of unlinked) if (await linkCreated(request)) details.linked = (details.linked ?? 0) + 1;
  return { ...result, details };
}

// ---------------------------------------------------------------------------------------------
// Health

/** For /api/health: only whether creation is on and the creator's token balance (null when off or unknown). */
export async function getCreationHealth(): Promise<{ enabled: boolean; tokens: number | null }> {
  const enabled = isCreationOffered();
  return { enabled, tokens: enabled ? await readTokens() : null };
}
