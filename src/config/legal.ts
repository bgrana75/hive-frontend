import { routes } from "./routes";
import { SITE } from "./site";

/**
 * The privacy notice and the terms of use (pages `/privacy` and `/terms`, text in the messages
 * files under `Legal.<document>`): the facts they name that are not words. Changing the effective
 * date or the contact is a one-line edit here. Pure; safe on the server and in the browser.
 */
export const LEGAL = {
  /** The day the current version of both documents applies, ISO `YYYY-MM-DD` (shown in the reader's language). */
  effectiveDate: "2026-12-25",
  /** Where readers write about their data or these terms: a Hive account, never an email address or a person. */
  contactAccount: SITE.appAccount,
} as const;

export const LEGAL_DOCUMENTS = ["privacy", "terms"] as const;
export type LegalDocumentId = (typeof LEGAL_DOCUMENTS)[number];

/** A document's page. */
export const legalPath = (document: LegalDocumentId): string => (document === "privacy" ? routes.privacy() : routes.terms());
