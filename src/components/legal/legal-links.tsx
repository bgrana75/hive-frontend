import Link from "next/link";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { LEGAL, LEGAL_DOCUMENTS, legalPath } from "@/config/legal";
import { routes } from "@/config/routes";
import { SITE } from "@/config/site";
import { JUST_SHOWN } from "@/domain/reading/reading";
import { RECENTLY_SEEN } from "@/domain/reading/recently-seen";

/**
 * Links to the privacy notice and the terms of use, and the rich-text tags every `Legal.*` message
 * may use. Works in Server and Client Components (no state).
 */

/** A link inside running UI text (the login note, Settings): visibly a link, quiet. */
const INLINE_LINK = "focus-ring rounded-sm font-semibold text-foreground underline decoration-muted-foreground underline-offset-2 hover:decoration-foreground";

/** The placeholders `Legal.*` messages use. */
export const LEGAL_VALUES = {
  siteName: SITE.name,
  appAccount: SITE.appAccount,
  contactAccount: LEGAL.contactAccount,
  recentlySeenDays: RECENTLY_SEEN.days,
  justShownMinutes: JUST_SHOWN.maxAgeSeconds / 60,
} as const;

/**
 * The tags `Legal.*` messages use: `<b>`, and links to the two documents, Settings, the private
 * lists (drafts, recently seen, not interested) and the contact account. `linkClass` styles the links (none inside `.hive-content`, whose prose styles them).
 */
export function legalTags(linkClass?: string) {
  const link = (href: string) =>
    function LegalTagLink(chunks: ReactNode) {
      return (
        <Link href={href} className={linkClass}>
          {chunks}
        </Link>
      );
    };
  return {
    b: (chunks: ReactNode) => <strong>{chunks}</strong>,
    privacy: link(routes.privacy()),
    terms: link(routes.terms()),
    settings: link(routes.settings()),
    drafts: link(routes.drafts()),
    recent: link(routes.recentlySeen()),
    notInterested: link(routes.notInterested()),
    contact: link(routes.user(LEGAL.contactAccount)),
  };
}

/**
 * One sentence pointing to the documents, in small muted text: under the login panel ("By continuing
 * you accept…"), on the new-account form, and in Settings → Privacy.
 */
export function LegalNote({ message }: { message: "consent" | "newAccount" | "settingsPrivacy" }) {
  const t = useTranslations("Legal.notes");
  return (
    <p data-slot="legal-note" className="text-xs text-muted-foreground">
      {t.rich(message, { ...LEGAL_VALUES, ...legalTags(INLINE_LINK) })}
    </p>
  );
}

/** The quiet row of links under the left navigation: Privacy · Terms. */
export function LegalLinks() {
  const t = useTranslations("Legal.links");
  return (
    <nav aria-label={t("label")} data-slot="legal-links">
      <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
        {LEGAL_DOCUMENTS.map((document) => (
          <li key={document}>
            <Link href={legalPath(document)} className="focus-ring rounded-sm hover:text-foreground hover:underline">
              {t(document)}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
