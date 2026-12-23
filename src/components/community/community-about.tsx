import { useFormatter, useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { RenderedBody } from "@/components/content/rendered-body";
import { Badge } from "@/components/ui/badge";
import { Card, CardTitle } from "@/components/ui/card";
import { Collapsible } from "@/components/ui/collapsible";
import { UserAvatar } from "@/components/user/user-avatar";
import { UserLink } from "@/components/user/user-link";
import type { CommunityProfile } from "@/domain/community/community";
import { languageName } from "@/lib/language-name";

/**
 * A community's "About" boxes, Reddit-style: About (description, created, language), Rules and
 * Team. The same sections in both places: as sidebar cards on wide screens
 * (`CommunityAboutCards`), and in one collapsed "About community" panel under the header on
 * narrower ones (`CommunityAboutPanel`).
 */

type Box = (props: { id: string; title: string; children: ReactNode }) => ReactNode;

const CardBox: Box = ({ id, title, children }) => (
  <Card as="section" aria-labelledby={id}>
    <CardTitle id={id}>{title}</CardTitle>
    {children}
  </Card>
);

const PlainBox: Box = ({ id, title, children }) => (
  <section aria-labelledby={id} className="flex flex-col gap-2.5 border-t border-border pt-3">
    <h3 id={id} className="text-sm font-semibold">
      {title}
    </h3>
    {children}
  </section>
);

function CommunityAboutSections({
  community,
  Box,
  idPrefix,
  aboutTitle,
}: {
  community: CommunityProfile;
  Box: Box;
  idPrefix: string;
  aboutTitle: string;
}) {
  const t = useTranslations("Community");
  const format = useFormatter();
  const locale = useLocale();
  return (
    <>
      <Box id={`${idPrefix}-about`} title={aboutTitle}>
        {community.descriptionHtml ? (
          <RenderedBody html={community.descriptionHtml} variant="compact" />
        ) : community.about ? (
          <p className="text-[13px] leading-relaxed text-muted-foreground">{community.about}</p>
        ) : null}
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[13px]">
          <dt className="text-muted-foreground">{t("about.created")}</dt>
          <dd>{format.dateTime(new Date(community.createdAt), { dateStyle: "medium" })}</dd>
          {community.lang ? (
            <>
              <dt className="text-muted-foreground">{t("about.language")}</dt>
              <dd>{languageName(community.lang, locale)}</dd>
            </>
          ) : null}
          <dt className="text-muted-foreground">{t("about.name")}</dt>
          <dd>{community.name}</dd>
        </dl>
      </Box>
      {community.rules.length > 0 ? (
        <Box id={`${idPrefix}-rules`} title={t("rules.title")}>
          <ol className="flex list-decimal flex-col gap-2 pl-5 text-[13px] leading-relaxed [overflow-wrap:anywhere] marker:text-muted-foreground">
            {community.rules.map((rule, index) => (
              <li key={index}>{rule}</li>
            ))}
          </ol>
        </Box>
      ) : null}
      {community.team && community.team.length > 0 ? (
        <Box id={`${idPrefix}-team`} title={t("team.title")}>
          <ul className="flex flex-col gap-2">
            {community.team.map((member) => (
              <li key={member.user.name} className="flex min-w-0 items-center gap-2.5 text-[13px]">
                <UserAvatar user={member.user} size="sm" decorative />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-medium">
                    <UserLink user={member.user} />
                  </span>
                  {member.title ? <span className="truncate text-xs text-muted-foreground">{member.title}</span> : null}
                </span>
                <Badge variant={member.role === "mod" ? "muted" : "outline"}>{t(`team.roles.${member.role}`)}</Badge>
              </li>
            ))}
          </ul>
        </Box>
      ) : null}
    </>
  );
}

/** The sections as sidebar cards (wide screens). */
export function CommunityAboutCards({ community }: { community: CommunityProfile }) {
  const t = useTranslations("Community");
  return <CommunityAboutSections community={community} Box={CardBox} idPrefix="community-side" aboutTitle={t("about.title")} />;
}

/** The sections in one collapsed panel (the community page shows it under the header below the sidebar breakpoint). */
export function CommunityAboutPanel({ community }: { community: CommunityProfile }) {
  const t = useTranslations("Community");
  return (
    <Card flushOnPhone>
      <Collapsible title={t("about.panel")}>
        <CommunityAboutSections community={community} Box={PlainBox} idPrefix="community-panel" aboutTitle={t("about.description")} />
      </Collapsible>
    </Card>
  );
}
