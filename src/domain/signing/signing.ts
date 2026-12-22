import { z } from "zod";

import { SITE } from "@/config/site";
import { likeIntentsSchema, likeOperations } from "@/domain/like/like";
import type { PostingOperation } from "@/lib/hive-operations";

/**
 * The allow-list of what the server signs (docs/AUTH.md §4): one typed builder per posting-level
 * action the app offers. A builder validates the input it is given and builds the operations itself
 * for the session's account; the server never signs an operation the browser supplies. Pure.
 *
 * Adding an action (vote, comment, follow, reblog, community subscribe) is one entry here, the
 * matching shape in the signer's own allow-list (src/server/signer), and the action's Server
 * Action. Nothing else changes.
 */
interface SigningBuilder<Schema extends z.ZodType> {
  input: Schema;
  build(account: string, input: z.infer<Schema>): PostingOperation[];
}

const builder = <Schema extends z.ZodType>(definition: SigningBuilder<Schema>) => definition;

export const SIGNING_BUILDERS = {
  /** A batch of likes and unlikes (LIKES_SPEC §2), one transaction. */
  like: builder({
    input: z.object({ intents: likeIntentsSchema }),
    build: (account, { intents }) => likeOperations(account, intents, SITE.hiveApp),
  }),
} as const;

export type SigningAction = keyof typeof SIGNING_BUILDERS;
export type SigningInput<Action extends SigningAction> = z.infer<(typeof SIGNING_BUILDERS)[Action]["input"]>;

/**
 * Why the server did not sign, as stable codes the browser maps to messages (src/chain/errors.ts):
 * - `not-linked`: not a Google session with a linked Hive account;
 * - `server-signing-off`: the kill switch is on, or the app account's key is not configured;
 * - `authority-missing`: the app account is not in the account's posting authority now;
 * - `rate-limited`, `invalid-input`;
 * - `rc-exhausted`: the account has too few Resource Credits;
 * - `failed`: the chain refused for another reason; `unavailable`: no node answered.
 */
export type SigningError =
  | "not-linked"
  | "server-signing-off"
  | "authority-missing"
  | "rate-limited"
  | "invalid-input"
  | "rc-exhausted"
  | "failed"
  | "unavailable";

export type SigningResult = { ok: true; txId: string } | { ok: false; error: SigningError };

/** Audit outcomes (signing_audit.outcome). */
export type SigningOutcome = "started" | "broadcast" | "refused" | "failed";
