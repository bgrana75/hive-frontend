import "server-only";

import { readCustodyKeys, readEmailFingerprintKey } from "@/config/custody-key";
import { singleton } from "@/server/singleton";

import { createCustody, type Custody } from "./custody";

export type { CustodyStatus, SealedOwnerKey } from "./custody";
export { CustodyError } from "./custody";

/**
 * The custody gateway (docs/AUTH.md §10). Only the account creator gateway and the account
 * creation DAL may import it (`boundaries/custody`), and only it reads the custody secrets
 * (`boundaries/custody-key`). It has no decrypt entry point: stage 1 only seals and self-checks.
 */
export const custody: Custody = singleton("custody", () => createCustody({ readKeys: readCustodyKeys, readEmailKey: readEmailFingerprintKey }));
