"use client";

import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { useEffect, useMemo, useState, type FormEvent } from "react";

import { CommunityAvatar } from "@/components/community/community-avatar";
import { TopicSign } from "@/components/topic/topic-row";
import { Combobox, ComboboxContent, ComboboxGroup, ComboboxInput, ComboboxItem } from "@/components/ui/combobox";
import { ChevronRightIcon, SearchIcon, SpinnerIcon } from "@/components/ui/icons";
import { UserAvatar } from "@/components/user/user-avatar";
import { routes } from "@/config/routes";
import { SITE } from "@/config/site";
import type { CommunitySummary } from "@/domain/community/community";
import type { TopicResult } from "@/domain/post/topic-directory";
import { directJumpOf, searchQueryOf, SEARCH_QUERY_MAX_LENGTH, type DirectJump, type SearchSuggestions } from "@/domain/search/search";
import type { PersonResult } from "@/domain/user/user-directory";

/** Wait this long after the last keystroke before asking for suggestions. */
const SUGGEST_DELAY_MS = 200;
/** Where suggestions come from (src/app/api/search/suggest/route.ts). */
const SUGGEST_URL = "/api/search/suggest";

type Suggestion =
  | { kind: "jump"; key: string; href: string; jump: DirectJump }
  | { kind: "search"; key: string; href: string; text: string }
  | { kind: "community"; key: string; href: string; community: CommunitySummary }
  | { kind: "person"; key: string; href: string; person: PersonResult }
  | { kind: "topic"; key: string; href: string; topic: TopicResult };

type GroupName = "go" | "search" | "communities" | "people" | "topics";
type SuggestionGroup = { value: GroupName; items: Suggestion[] };

type Status = "idle" | "loading" | "failed" | "rate-limited";

/**
 * Loads suggestions for `text` (a parsed query) after a pause in typing; a newer text cancels the
 * request in flight. Below the minimum length nothing is asked.
 */
function useSuggestions(text: string | null): { suggestions: SearchSuggestions | null; status: Status } {
  const [state, setState] = useState<{ text: string | null; suggestions: SearchSuggestions | null; status: Status }>({
    text: null,
    suggestions: null,
    status: "idle",
  });
  useEffect(() => {
    if (text === null) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setState((current) => ({ ...current, text, status: "loading" }));
      fetch(`${SUGGEST_URL}?q=${encodeURIComponent(text)}`, { signal: controller.signal, headers: { accept: "application/json" } })
        .then(async (response) => {
          if (response.status === 429) return setState({ text, suggestions: null, status: "rate-limited" });
          if (!response.ok) return setState({ text, suggestions: null, status: "failed" });
          setState({ text, suggestions: (await response.json()) as SearchSuggestions, status: "idle" });
        })
        .catch((error: unknown) => {
          if (!(error instanceof DOMException && error.name === "AbortError")) setState({ text, suggestions: null, status: "failed" });
        });
    }, SUGGEST_DELAY_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [text]);
  // Suggestions for an older text are not shown under a newer one.
  return text !== null && state.text === text ? state : { suggestions: null, status: text === null ? "idle" : "loading" };
}

export type SearchComboboxProps = {
  /** Called after it navigates (the phone sheet closes itself). */
  onNavigate?: () => void;
  autoFocus?: boolean;
  /** id of the input (for a label elsewhere). */
  id?: string;
};

/**
 * The search box with suggestions (the top bar, and the phone search sheet). Typing shows, after a
 * short pause, a few communities, people and topics and "Search for …", in groups, from the shared
 * Combobox: arrows move, Enter opens the highlighted one, Escape closes. Enter with nothing
 * highlighted searches: a query that names a page (`@name`, `#tag`, `hive-NNN`, a Hive link from
 * any front-end) goes straight there, anything else opens /search. Without JavaScript the form
 * still submits to /search.
 */
export function SearchCombobox({ onNavigate, autoFocus, id }: SearchComboboxProps) {
  const t = useTranslations("Search");
  const p = useTranslations("Post");
  const community = useTranslations("Community");
  const format = useFormatter();
  const router = useRouter();
  const [text, setText] = useState("");
  const query = searchQueryOf(text);
  const { suggestions, status } = useSuggestions(query.status === "ok" ? query.text : null);

  const go = (href: string) => {
    router.push(href);
    onNavigate?.();
  };

  const groups = useMemo<SuggestionGroup[]>(() => {
    if (query.status !== "ok") return [];
    const jump = directJumpOf(query.text);
    const list: SuggestionGroup[] = [];
    if (jump) list.push({ value: "go", items: [{ kind: "jump", key: `jump:${jump.path}`, href: jump.path, jump }] });
    list.push({ value: "search", items: [{ kind: "search", key: "search", href: routes.search(query.text), text: query.text }] });
    const found = suggestions ?? { communities: [], people: [], topics: [] };
    const add = (value: GroupName, items: Suggestion[]) => {
      if (items.length > 0) list.push({ value, items });
    };
    add("communities", found.communities.map((item) => ({ kind: "community", key: `c:${item.name}`, href: item.url, community: item })));
    add("people", found.people.map((item) => ({ kind: "person", key: `u:${item.name}`, href: item.profileUrl, person: item })));
    add("topics", found.topics.map((item) => ({ kind: "topic", key: `t:${item.tag}`, href: item.url, topic: item })));
    return list;
  }, [query.status, query.status === "ok" ? query.text : null, suggestions]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (query.status !== "ok") return go(routes.search(query.status === "too-short" ? query.text : undefined));
    const jump = directJumpOf(query.text);
    go(jump ? jump.path : routes.search(query.text));
  };

  const statusLine =
    status === "loading" ? (
      <>
        <SpinnerIcon aria-hidden className="size-3.5 animate-spin" />
        {t("suggest.searching")}
      </>
    ) : status === "failed" ? (
      t("suggest.failed")
    ) : status === "rate-limited" ? (
      t("suggest.rateLimited")
    ) : null;

  const detail = (item: Suggestion): string | null => {
    if (item.kind === "community") {
      return community("subscribers", { count: item.community.subscribers, formatted: format.number(item.community.subscribers) });
    }
    return item.kind === "person" && item.person.displayName !== item.person.name ? item.person.displayName : null;
  };

  const label = (item: Suggestion): string => {
    switch (item.kind) {
      case "jump":
        return item.jump.kind === "profile"
          ? t("jump.profile", { account: item.jump.account })
          : item.jump.kind === "topic"
            ? t("jump.topic", { tag: item.jump.tag })
            : item.jump.kind === "community"
              ? t("jump.community", { name: item.jump.name })
              : t("jump.url", { siteName: SITE.name });
      case "search":
        return t("suggest.searchFor", { query: item.text });
      case "community":
        return item.community.title;
      case "person":
        return p("author", { name: item.person.name });
      case "topic":
        return p("topic", { tag: item.topic.tag });
    }
  };

  return (
    <form action={routes.search()} role="search" onSubmit={submit} className="w-full">
      <Combobox<Suggestion>
        items={groups}
        filter={null}
        value={null}
        inputValue={text}
        autoHighlight={false}
        itemToStringLabel={label}
        isItemEqualToValue={(item, other) => item.key === other.key}
        onInputValueChange={(value, details) => {
          if (details.reason !== "item-press") setText(value);
        }}
        onValueChange={(item) => {
          if (item) go(item.href);
        }}
      >
        <ComboboxInput
          id={id}
          name="q"
          type="search"
          enterKeyHint="search"
          autoComplete="off"
          maxLength={SEARCH_QUERY_MAX_LENGTH}
          autoFocus={autoFocus}
          aria-label={t("box.label")}
          placeholder={t("box.placeholder")}
          leading={<SearchIcon aria-hidden className="size-[18px] text-muted-foreground" />}
        />
        <ComboboxContent<SuggestionGroup> busy={status === "loading"} status={statusLine}>
          {(group) => (
            <ComboboxGroup key={group.value} label={t(`suggest.groups.${group.value}`)} items={group.items}>
              {(item: Suggestion) => (
                <ComboboxItem key={item.key} value={item}>
                  <SuggestionRow item={item} label={label(item)} detail={detail(item)} />
                </ComboboxItem>
              )}
            </ComboboxGroup>
          )}
        </ComboboxContent>
      </Combobox>
    </form>
  );
}

function SuggestionRow({ item, label, detail }: { item: Suggestion; label: string; detail: string | null }) {
  const picture =
    item.kind === "community" ? (
      <CommunityAvatar community={item.community} size="sm" decorative />
    ) : item.kind === "person" ? (
      <UserAvatar user={item.person} size="sm" decorative />
    ) : item.kind === "topic" ? (
      <TopicSign size="sm" />
    ) : (
      <span aria-hidden className="flex size-8 shrink-0 items-center justify-center text-muted-foreground">
        {item.kind === "search" ? <SearchIcon className="size-4" /> : <ChevronRightIcon className="size-4" />}
      </span>
    );
  return (
    <>
      {picture}
      <span className="flex min-w-0 flex-col">
        <span className="truncate font-medium">{label}</span>
        {detail ? <span className="truncate text-xs text-muted-foreground">{detail}</span> : null}
      </span>
    </>
  );
}
