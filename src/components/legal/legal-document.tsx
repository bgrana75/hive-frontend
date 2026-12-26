import { useFormatter, useMessages, useTranslations } from "next-intl";

import { PageTitle } from "@/components/shell/page-layout";
import { Card } from "@/components/ui/card";
import { LEGAL, type LegalDocumentId } from "@/config/legal";
import type { MessageTree } from "@/i18n/messages";

import { LEGAL_VALUES, legalTags } from "./legal-links";

type LegalTranslator = ReturnType<typeof useTranslations<"Legal">>;
/** A dotted key under `Legal`. The document's keys are read from the messages themselves, so they are cast once, here. */
type LegalKey = Parameters<LegalTranslator["rich"]>[0];

/**
 * The privacy notice or the terms of use, from `Legal.<document>` in the messages (the one way
 * long text is kept: docs/I18N.md §5): its title, the effective date (LEGAL.effectiveDate, in the
 * reader's language), a summary, then each entry of `sections` in order as a heading and its
 * `body`, where a string is a paragraph and a group of strings a bulleted list. Text uses the
 * content renderer's prose (`.hive-content`); messages may hold `<b>` and the links of `legalTags`.
 * A section's key is its anchor (`/privacy#reading`). Works as a Server Component (static page).
 */
export function LegalDocument({ document }: { document: LegalDocumentId }) {
  const t = useTranslations("Legal");
  const format = useFormatter();
  // The structure (which sections, paragraphs and lists, in order) is read from the messages; the words through `t`.
  const sections: MessageTree = useMessages().Legal[document].sections;
  const rich = (key: string) => t.rich(key as LegalKey, { ...LEGAL_VALUES, ...legalTags() });
  const date = format.dateTime(new Date(`${LEGAL.effectiveDate}T00:00:00Z`), { dateStyle: "long", timeZone: "UTC" });

  return (
    <>
      <div className="flex flex-col gap-1 px-3 pt-3 sm:px-0 sm:pt-0">
        <PageTitle>{t(`${document}.title`)}</PageTitle>
        <p className="text-sm text-muted-foreground">{t("effective", { date })}</p>
      </div>
      <Card as="article" padding="lg" flushOnPhone data-slot="legal-document">
        <div className="hive-content">
          <p>{rich(`${document}.summary`)}</p>
          {Object.entries(sections).map(([id, section]) => {
            if (typeof section === "string") return null;
            const base = `${document}.sections.${id}`;
            return (
              <section key={id} aria-labelledby={id} className="[&>*+*]:mt-4">
                <h2 id={id} className="scroll-mt-24">{rich(`${base}.heading`)}</h2>
                {Object.entries(typeof section.body === "object" ? section.body : {}).map(([block, value]) =>
                  typeof value === "string" ? (
                    <p key={block}>{rich(`${base}.body.${block}`)}</p>
                  ) : (
                    <ul key={block}>
                      {Object.keys(value).map((item) => (
                        <li key={item}>{rich(`${base}.body.${block}.${item}`)}</li>
                      ))}
                    </ul>
                  ),
                )}
              </section>
            );
          })}
        </div>
      </Card>
    </>
  );
}
