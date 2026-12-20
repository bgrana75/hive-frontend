import type { Metadata } from "next";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { ActionBar } from "@/components/content/action-bar";
import { CheckboxField, SwitchField } from "@/components/form/choice-field";
import { RadioGroupField } from "@/components/form/radio-group-field";
import { SelectField } from "@/components/form/select-field";
import { TextField } from "@/components/form/text-field";
import { TextareaField } from "@/components/form/textarea-field";
import { LikeButton } from "@/components/like/like-button";
import { ThemeSwitcher } from "@/components/theme/theme-switcher";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty";
import * as Icons from "@/components/ui/icons";
import { Pagination } from "@/components/ui/pagination";
import { SearchBox } from "@/components/ui/search-box";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { VoteBadge } from "@/components/vote/vote-badge";
import { TipButton } from "@/components/wallet/tip-button";

import { ActionBarDemo, DialogDemo, DropdownDemo, LikeDemo, LoadMoreDemo, ToastDemo, TooltipDemo } from "./demos";

/** Shown on the deployed server for design checks, never indexed. */
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

const ICON_NAMES = Object.keys(Icons).filter((name) => name.endsWith("Icon")) as (keyof typeof Icons)[];

const TOKENS = [
  ["background", "bg-background"],
  ["card", "bg-card"],
  ["foreground", "bg-foreground"],
  ["muted-foreground", "bg-muted-foreground"],
  ["border", "bg-border"],
  ["input", "bg-input"],
  ["accent", "bg-accent"],
  ["primary", "bg-primary"],
  ["like", "bg-like"],
  ["like-surface", "bg-like-surface"],
  ["payout", "bg-payout"],
  ["destructive", "bg-destructive"],
] as const;

export default function DevUiPage() {
  const t = useTranslations("DevUi");
  const s = useTranslations("DevUi.sample");

  return (
    <main className="mx-auto flex w-full max-w-[760px] flex-col gap-10 px-4 py-8 sm:px-6">
      <header className="flex flex-col gap-4">
        <h1 className="text-[30px] leading-tight font-semibold">{t("title")}</h1>
        <p className="text-muted-foreground">{t("intro")}</p>
        <ThemeSwitcher />
      </header>

      <Section title={t("sections.composed")} description={t("descriptions.composed")}>
        <Card as="article">
          <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
            <Avatar name={s("community")} size="xs" decorative />
            <a href="#composed" className="focus-ring rounded-sm font-semibold text-foreground hover:underline">
              {s("community")}
            </a>
            <span aria-hidden>{s("dot")}</span>
            <span>{s("author", { name: s("postAuthor") })}</span>
            <span aria-hidden>{s("dot")}</span>
            <span>{s("postAge")}</span>
          </div>
          <a href="#composed" className="focus-ring rounded-sm text-[19px] leading-snug font-semibold hover:underline">
            {s("postTitle")}
          </a>
          <p className="line-clamp-2 text-sm leading-relaxed text-muted-foreground">{s("postExcerpt")}</p>
          <ImagePlaceholder label={s("postImage")} />
          <ActionBarDemo variant="card" likes={86} replies={22} amount={s("postPayout")} />
        </Card>

        <Card as="article" className="flex-row gap-3">
          <Avatar name={s("snapAuthor")} size="lg" decorative />
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <div className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
              <span className="font-semibold text-foreground">{s("author", { name: s("snapAuthor") })}</span>
              <span aria-hidden>{s("dot")}</span>
              <span>{s("snapAge")}</span>
              <span className="ml-auto">
                <Badge>{s("via", { app: s("snapApp") })}</Badge>
              </span>
            </div>
            <p className="text-base leading-normal">{s("snapText")}</p>
            <ActionBarDemo variant="snap" likes={12} replies={3} amount={s("snapPayout")} />
          </div>
        </Card>
      </Section>

      <Section title={t("sections.buttons")} description={t("descriptions.buttons")}>
        <Row label={t("labels.variants")}>
          <Button variant="primary">{t("labels.primary")}</Button>
          <Button variant="secondary">{t("labels.secondary")}</Button>
          <Button variant="ghost">{t("labels.ghost")}</Button>
        </Row>
        <Row label={t("labels.small")}>
          <Button variant="primary" size="sm">{t("labels.primary")}</Button>
          <Button variant="secondary" size="sm">{t("labels.secondary")}</Button>
          <Button variant="ghost" size="sm">{t("labels.ghost")}</Button>
        </Row>
        <Row label={t("labels.withIcon")}>
          <Button variant="primary">
            <Icons.PlusIcon aria-hidden />
            {t("labels.createPost")}
          </Button>
          <Button variant="secondary" size="icon" label={t("labels.search")}>
            <Icons.SearchIcon />
          </Button>
          <Button variant="ghost" size="icon" label={t("labels.share")}>
            <Icons.ShareIcon />
          </Button>
          <Button variant="ghost" size="icon-sm" label={t("labels.close")}>
            <Icons.CloseIcon />
          </Button>
        </Row>
        <Row label={t("labels.states")}>
          <Button variant="primary" loading>{t("labels.saving")}</Button>
          <Button variant="secondary" loading>{t("labels.saving")}</Button>
          <Button variant="primary" disabled>{t("labels.disabled")}</Button>
          <Button variant="ghost" aria-pressed>{t("labels.pressed")}</Button>
        </Row>
      </Section>

      <Section title={t("sections.fields")} description={t("descriptions.fields")}>
        <Card padding="lg" className="gap-6">
          <SearchBox label={t("fields.searchLabel")} placeholder={t("fields.searchPlaceholder")} />
          <TextField label={t("fields.name")} placeholder={t("fields.namePlaceholder")} />
          <TextField label={t("fields.title")} hint={t("fields.titleHint")} required />
          <TextField label={t("fields.account")} defaultValue={t("fields.accountValue")} error={t("fields.accountError")} />
          <TextField label={t("fields.disabled")} defaultValue={t("fields.disabledValue")} disabled />
          <TextareaField label={t("fields.comment")} placeholder={t("fields.commentPlaceholder")} hint={t("fields.commentHint")} />
          <SelectField
            label={t("fields.language")}
            placeholder={t("fields.languagePlaceholder")}
            options={[
              { value: "en", label: t("fields.languages.en") },
              { value: "es", label: t("fields.languages.es") },
              { value: "pt", label: t("fields.languages.pt") },
            ]}
          />
          <SelectField
            label={t("fields.community")}
            error={t("fields.communityError")}
            options={[{ value: "photography", label: s("community") }]}
          />
          <RadioGroupField
            label={t("fields.feed")}
            hint={t("fields.feedHint")}
            defaultValue="foryou"
            options={[
              { value: "foryou", label: t("fields.feeds.foryou") },
              { value: "following", label: t("fields.feeds.following") },
              { value: "latest", label: t("fields.feeds.latest") },
            ]}
          />
          <CheckboxField label={t("fields.nsfw")} hint={t("fields.nsfwHint")} />
          <CheckboxField label={t("fields.terms")} error={t("fields.termsError")} />
          <SwitchField label={t("fields.notifications")} defaultChecked />
          <SwitchField label={t("fields.disabledSwitch")} disabled />
        </Card>
      </Section>

      <Section title={t("sections.tabs")} description={t("descriptions.tabs")}>
        <Tabs defaultValue="best">
          <TabsList aria-label={t("tabs.sortLabel")}>
            <TabsTrigger value="best">{t("tabs.best")}</TabsTrigger>
            <TabsTrigger value="hot">{t("tabs.hot")}</TabsTrigger>
            <TabsTrigger value="new">{t("tabs.new")}</TabsTrigger>
            <TabsTrigger value="top">{t("tabs.top")}</TabsTrigger>
          </TabsList>
          <TabsContent value="best">
            <p className="text-sm text-muted-foreground">{t("tabs.panel", { tab: t("tabs.best") })}</p>
          </TabsContent>
          <TabsContent value="hot">
            <p className="text-sm text-muted-foreground">{t("tabs.panel", { tab: t("tabs.hot") })}</p>
          </TabsContent>
          <TabsContent value="new">
            <p className="text-sm text-muted-foreground">{t("tabs.panel", { tab: t("tabs.new") })}</p>
          </TabsContent>
          <TabsContent value="top">
            <p className="text-sm text-muted-foreground">{t("tabs.panel", { tab: t("tabs.top") })}</p>
          </TabsContent>
        </Tabs>
        <Tabs defaultValue="new">
          <TabsList aria-label={t("tabs.commentSortLabel")}>
            <TabsTrigger value="best" size="sm">{t("tabs.best")}</TabsTrigger>
            <TabsTrigger value="new" size="sm">{t("tabs.new")}</TabsTrigger>
            <TabsTrigger value="old" size="sm">{t("tabs.old")}</TabsTrigger>
          </TabsList>
        </Tabs>
      </Section>

      <Section title={t("sections.actions")} description={t("descriptions.actions")}>
        <Row label={t("labels.like")}>
          <LikeDemo liked={false} count={86} />
          <LikeDemo liked count={113} />
          <LikeButton liked count={1234} pending />
          <LikeDemo liked={false} count={9} size="sm" />
          <LikeDemo liked count={6} size="sm" />
        </Row>
        <Row label={t("labels.vote")}>
          <VoteBadge amount={s("postPayout")} />
          <VoteBadge amount={s("postPayout")} vote="up" />
          <VoteBadge amount={s("postPayout")} pending />
          <VoteBadge amount={s("finalPayout")} paidOut />
        </Row>
        <Row label={t("labels.voteCompact")}>
          <VoteBadge amount={s("commentPayout")} size="sm" />
          <VoteBadge amount={s("commentPayout")} size="sm" vote="down" />
          <VoteBadge amount={s("commentPayout")} size="sm" paidOut />
        </Row>
        <Row label={t("labels.tip")}>
          <TipButton />
          <TipButton size="sm" />
        </Row>
        <Stack label={t("labels.actionBarCard")}>
          <ActionBarDemo variant="card" likes={112} replies={24} amount={s("postPayout")} />
        </Stack>
        <Stack label={t("labels.actionBarPaidOut")}>
          <ActionBar
            variant="card"
            like={{ liked: true, count: 57 }}
            replies={{ count: 0 }}
            vote={{ amount: s("finalPayout"), paidOut: true }}
            save={{ saved: true }}
          />
        </Stack>
        <Stack label={t("labels.actionBarSnap")}>
          <ActionBarDemo variant="snap" likes={31} replies={3} amount={s("snapPayout")} />
        </Stack>
        <Stack label={t("labels.actionBarComment")}>
          <ActionBarDemo variant="comment" likes={9} replies={0} amount={s("commentPayout")} />
        </Stack>
      </Section>

      <Section title={t("sections.display")} description={t("descriptions.display")}>
        <Row label={t("labels.badges")}>
          <Badge>{s("via", { app: s("snapApp") })}</Badge>
          <Badge size="md" render={<a href="#display" />}>{s("tag")}</Badge>
          <Badge variant="outline">{t("labels.outline")}</Badge>
          <Badge variant="primary">{t("labels.new")}</Badge>
        </Row>
        <Row label={t("labels.avatars")}>
          <Avatar name={s("community")} size="xs" />
          <Avatar name={s("commentAuthor")} size="sm" />
          <Avatar name={s("postAuthor")} size="md" />
          <Avatar name={s("snapAuthor")} size="lg" />
          <Avatar name={s("brokenImage")} src="data:image/png;base64,AA==" size="lg" />
        </Row>
        <Card>
          <CardTitle>{t("labels.cardTitle")}</CardTitle>
          <CardDescription>{t("labels.cardDescription")}</CardDescription>
          <Separator />
          <CardDescription>{t("labels.separatorBelow")}</CardDescription>
        </Card>
      </Section>

      <Section title={t("sections.feedback")} description={t("descriptions.feedback")}>
        <Stack label={t("labels.skeleton")}>
          <Card>
            <div className="flex items-center gap-2">
              <Skeleton className="size-[22px] rounded-full" />
              <Skeleton className="h-3.5 w-40" />
            </div>
            <Skeleton className="h-5 w-3/4" />
            <Skeleton className="h-3.5 w-full" />
            <Skeleton className="h-3.5 w-5/6" />
          </Card>
        </Stack>
        <Row label={t("labels.spinner")}>
          <Spinner />
        </Row>
        <Stack label={t("labels.empty")}>
          <EmptyState
            title={t("empty.title")}
            description={t("empty.description")}
            action={<Button variant="secondary">{t("empty.action")}</Button>}
          />
        </Stack>
        <Stack label={t("labels.toast")}>
          <ToastDemo />
        </Stack>
      </Section>

      <Section title={t("sections.overlays")} description={t("descriptions.overlays")}>
        <Row label={t("labels.overlays")}>
          <DialogDemo />
          <DropdownDemo />
          <TooltipDemo />
        </Row>
      </Section>

      <Section title={t("sections.paging")} description={t("descriptions.paging")}>
        <Stack label={t("labels.pagination")}>
          <Pagination nextHref="/dev/ui?page=2" status={t("labels.page", { page: 1 })} />
          <Pagination previousHref="/dev/ui" nextHref="/dev/ui?page=3" status={t("labels.page", { page: 2 })} />
        </Stack>
        <Stack label={t("labels.loadMore")}>
          <LoadMoreDemo />
        </Stack>
      </Section>

      <Section title={t("sections.icons")} description={t("descriptions.icons")}>
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {ICON_NAMES.map((name) => {
            const Icon = Icons[name] as Icons.IconComponent;
            return (
              <li key={name} className="flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-[13px]">
                <Icon aria-hidden className="size-[18px]" />
                {name}
              </li>
            );
          })}
        </ul>
      </Section>

      <Section title={t("sections.tokens")} description={t("descriptions.tokens")}>
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {TOKENS.map(([name, swatch]) => (
            <li key={name} className="flex items-center gap-2 text-[13px]">
              <span aria-hidden className={`size-8 shrink-0 rounded-lg border border-border ${swatch}`} />
              {name}
            </li>
          ))}
        </ul>
      </Section>
    </main>
  );
}

function Section({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  const id = title.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  return (
    <section aria-labelledby={id} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id={id} className="text-xl font-semibold">
          {title}
        </h2>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      {children}
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{label}</h3>
      <div className="flex flex-wrap items-center gap-3">{children}</div>
    </div>
  );
}

function Stack({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{label}</h3>
      {children}
    </div>
  );
}

function ImagePlaceholder({ label }: { label: string }) {
  return (
    <div className="flex h-65 items-center justify-center gap-2 rounded-lg bg-muted text-[13px] text-muted-foreground">
      <Icons.ImageIcon aria-hidden className="size-5" />
      {label}
    </div>
  );
}
