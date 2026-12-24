import "server-only";

import { env } from "@/config/env";
import { readAppPostingKey } from "@/config/signer-key";
import { SITE } from "@/config/site";
import { broadcastTransaction, getHeadBlock, HiveRpcError } from "@/server/hive-rpc";
import { createLogger } from "@/server/logger";
import { singleton } from "@/server/singleton";

import { createSigner, type Signer } from "./signer";

export type { SignerErrorKind, SignerStatus, SigningContext } from "./signer";
export { SignerError, SIGNABLE_CUSTOM_JSON_IDS } from "./signer";

/**
 * The signer gateway (docs/AUTH.md §4). Only the signing DAL (src/domain/signing/signing.data.ts)
 * may import it (lint boundary `boundaries/signer`), and only this gateway may import the key's
 * module (`boundaries/signer-key`). The kill switch is SERVER_SIGNING_ENABLED, read on every call;
 * image uploads also need IMAGE_UPLOAD_ENABLED.
 */
const log = createLogger("signer");

export const signer: Signer = singleton("signer", () =>
  createSigner({
    enabled: () => env.SERVER_SIGNING_ENABLED,
    imageUploadEnabled: () => env.IMAGE_UPLOAD_ENABLED,
    appAccount: SITE.appAccount,
    readKey: readAppPostingKey,
    getHeadBlock,
    broadcast: broadcastTransaction,
    describeError: (error) =>
      error instanceof HiveRpcError
        ? { refused: error.kind === "rpc", message: error.message }
        : { refused: false, message: "" },
    onKeyInvalid: () => log.error("HIVEBRAPP_POSTING_KEY is set but is not a valid private key; server signing is off"),
  }),
);
