import { z } from "zod";

/**
 * Hive API times: `2026-12-20T09:09:00`, UTC without a zone mark. The one place they are checked
 * and read.
 */

/** A chain time as text (checked, not converted). */
export const chainTimeText = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);

/** A chain time text as a Date (UTC). */
export const fromChainTime = (time: string): Date => new Date(`${time}Z`);

/** A chain time, checked and read as a Date. */
export const chainTimeSchema = chainTimeText.transform(fromChainTime);
