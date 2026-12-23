import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { getAppAuthorityStatus, invalidateAppAuthority } from "@/domain/app-authority/app-authority.data";
import { hitRateLimit } from "@/domain/rate-limit/rate-limit.data";
import type { Session } from "@/domain/session/session";
import { getDb } from "@/server/db";
import { createLogger } from "@/server/logger";
import { signer, SignerError, type SignerErrorKind } from "@/server/signer";

import { signingBuilder, type SigningAction, type SigningError, type SigningResult } from "./signing";
import { finishAudit, writeAudit as audit } from "./signing-audit.data";

/**
 * The signing DAL (docs/AUTH.md §4, §9): the only caller of the signer gateway. Every attempt goes
 * through the same checks, in this order, and is written to the audit (signing_audit):
 *
 * 1. the input is valid for the action's builder (the allow-list, src/domain/signing/signing.ts);
 * 2. the session is a Google session whose account is linked to it NOW (the link is read again);
 * 3. the signer is ready: kill switch off, the app account's key configured and valid;
 * 4. the app account is in the account's posting authority (briefly cached; refreshed on refusal);
 * 5. the action's own per-account limits, then the per-account and global ones (rate-limit.ts);
 * 6. the operations are built here, for the session's account, and the gateway signs and sends them.
 *
 * The acting account is always `session.account`, which the caller took from the session.
 */

const log = createLogger("signing");

/** Whether the signer can sign at all right now (kill switch off, key configured). No I/O. */
export function isServerSigningReady(): boolean {
  return signer.status() === "ready";
}

const SIGNER_ERRORS: Record<SignerErrorKind, SigningError> = {
  "switched-off": "server-signing-off",
  "not-configured": "server-signing-off",
  "invalid-key": "server-signing-off",
  "not-allowed": "invalid-input",
  "rc-exhausted": "rc-exhausted",
  "authority-missing": "authority-missing",
  rejected: "failed",
  unavailable: "unavailable",
  "image-upload-off": "server-signing-off",
};

/**
 * Builds, signs and broadcasts `action` for the session's account with the app account's key.
 * Never throws for expected refusals; throws only when the database is unreachable (then nothing
 * was signed, because the audit row is written first).
 */
export async function signForUser(session: Session, action: SigningAction, rawInput: unknown): Promise<SigningResult> {
  const account = session.account;
  const builder = signingBuilder(action);
  const parsed = builder.input.safeParse(rawInput);
  if (!parsed.success) {
    await audit(account, action, {}, "refused", "invalid-input");
    return { ok: false, error: "invalid-input" };
  }
  const detail = parsed.data as Prisma.InputJsonValue;
  const refuse = async (error: SigningError): Promise<SigningResult> => {
    await audit(account, action, detail, "refused", error);
    return { ok: false, error };
  };

  if (session.method !== "google") return refuse("not-linked");
  const link = await getDb().accountLink.findUnique({ where: { account }, select: { account: true } });
  if (!link) return refuse("not-linked");
  if (!isServerSigningReady()) return refuse("server-signing-off");

  let status: Awaited<ReturnType<typeof getAppAuthorityStatus>>;
  try {
    status = await getAppAuthorityStatus(account);
  } catch {
    return refuse("unavailable");
  }
  if (status !== "granted") return refuse("authority-missing");

  const limits = [
    ...builder.limits.map((bucket) => [bucket, `account:${account}`] as const),
    ["serverSignAccount", `account:${account}`] as const,
    ["serverSignGlobal", "all"] as const,
  ];
  for (const [bucket, subject] of limits) {
    if (!(await hitRateLimit(bucket, subject)).allowed) return refuse("rate-limited");
  }

  const operations = builder.build(account, parsed.data);
  const auditId = await audit(account, action, detail, "started");
  try {
    const { txId } = await signer.signAndBroadcast(operations, account);
    await finishAudit(auditId, "broadcast", null, txId);
    return { ok: true, txId };
  } catch (error) {
    const kind: SignerErrorKind = error instanceof SignerError ? error.kind : "unavailable";
    const txId = error instanceof SignerError ? error.txId : null;
    const rule = error instanceof SignerError ? error.rule : null;
    if (!(error instanceof SignerError)) log.error(`signAndBroadcast failed: ${error instanceof Error ? error.name : "unknown"}`);
    await finishAudit(auditId, txId ? "failed" : "refused", rule ?? kind, txId);
    if (kind === "authority-missing") invalidateAppAuthority(account);
    return { ok: false, error: rule ?? SIGNER_ERRORS[kind] };
  }
}
