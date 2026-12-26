"use client";

import { useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState } from "react";

import { UserAvatar } from "@/components/user/user-avatar";
import { Combobox, ComboboxContent, ComboboxGroup, ComboboxInput, ComboboxItem } from "@/components/ui/combobox";
import { CommunitiesIcon, SpinnerIcon } from "@/components/ui/icons";
import { sortCommunitiesByTitle, type CommunityRef, type CommunitySummary } from "@/domain/community/community";
import { findCommunities } from "@/domain/community/community.actions";
import { toUserRef } from "@/domain/user/user";

import { CommunityAvatar } from "./community-avatar";

/** Wait this long after the last keystroke before searching. */
const SEARCH_DELAY_MS = 250;

/** Input changes that come from the author typing or clearing, not from Base UI echoing a label. */
const TYPED_REASONS = new Set<string>(["input-change", "input-clear", "clear-press"]);

/** A community the picker offers before typing, with its second line ("12 snaps", "Joined"). */
export type CommunitySuggestion = CommunityRef & { detail: string };

/** The null choice: the author's own blog (where a post goes), or everything (a filter). */
type Choice =
  | { kind: "blog" }
  | { kind: "all" }
  | ({ kind: "community" } & CommunityRef & { subscribers?: number; detail?: string });

const BLOG_CHOICE: Choice = { kind: "blog" };
const ALL_CHOICE: Choice = { kind: "all" };

const choiceKey = (choice: Choice) => (choice.kind === "community" ? choice.name : choice.kind);

/** The list's sections, in order; a divider separates them. */
type ChoiceGroup = { value: "top" | "joined" | "popular" | "found" | "selected"; items: Choice[] };

type CommonProps = {
  /** The chosen community, or null for the null choice (the blog, or all). */
  value: CommunityRef | null;
  onChange: (community: CommunityRef | null) => void;
  /** id for the label's `htmlFor`. */
  id?: string;
  disabled?: boolean;
  "aria-describedby"?: string;
  "aria-label"?: string;
};

export type CommunityPickerProps = CommonProps &
  (
    | {
        /** "Post to": null is the author's blog, shown with their name and picture. */
        account: string;
        /**
         * The communities the author joined (`useJoinedCommunities()`): undefined while loading,
         * null when unavailable. All of them are listed before typing, by title.
         */
        joined: readonly CommunitySummary[] | null | undefined;
        /** The null choice is no community at all (a snap), with this label and second line, not the author's blog. */
        none?: { label: string; detail: string };
        /**
         * No null choice at all: a community must be picked (a cross-post's target). `value` null is
         * "none picked yet": the field shows its placeholder.
         */
        required?: boolean;
        all?: undefined;
        suggestions?: undefined;
      }
    | {
        /** A filter: null is "all", with this label and second line. */
        all: { label: string; detail: string };
        account?: undefined;
        joined?: undefined;
        none?: undefined;
        required?: undefined;
        /** What the list offers before typing (instead of the most subscribed communities). */
        suggestions?: readonly CommunitySuggestion[];
      }
  );

/**
 * One community from a searchable list, built on the shared Combobox (keyboard, pointer and touch
 * alike; the list scrolls past about nine rows). Typing searches every community by name or title
 * (our community mirror, `findCommunities`).
 * - "Post to" (`account`): the author's own blog first, then every community they joined, A to Z
 *   (`sortCommunitiesByTitle`); with none joined, a hint and the most subscribed communities.
 *   With `none` (a snap's community), the first choice is "No community" instead of the blog; with
 *   `required` (a cross-post's target) there is no first choice: only communities.
 * - A filter (`all`): "All communities" first; before typing, `suggestions` (or the most subscribed).
 */
export function CommunityPicker({ account, joined, all, none, required = false, suggestions, value, onChange, id, disabled, ...aria }: CommunityPickerProps) {
  const t = useTranslations("PostComposer");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<CommunitySummary[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [searching, setSearching] = useState(false);
  const opened = useRef(false);
  const request = useRef(0);

  const typing = query.trim() !== "";
  const postTo = account !== undefined;
  const joinedLoading = postTo && joined === undefined;
  const noneJoined = postTo && joined !== undefined && (joined === null || joined.length === 0);
  // Before typing, the most subscribed communities fill the list when nothing else does.
  const wantsPopular = postTo ? noneJoined : !suggestions;

  // Stable objects: Base UI treats a new selected value as a new choice and writes its label back
  // into the input, which would wipe what the author is typing on every render.
  const nullChoice = all ? ALL_CHOICE : BLOG_CHOICE;
  const selected = useMemo<Choice | null>(() => (value === null ? (required ? null : nullChoice) : { kind: "community", ...value }), [nullChoice, required, value?.name, value?.title, value?.avatarUrl]); // eslint-disable-line react-hooks/exhaustive-deps -- by content, not identity
  const search = (text: string) => {
    const ticket = ++request.current;
    setSearching(true);
    void findCommunities(text)
      .then((result) => {
        if (ticket !== request.current) return;
        setFailed(!result.success);
        setResults(result.success ? result.data : []);
      })
      .catch(() => {
        if (ticket === request.current) setFailed(true);
      })
      .finally(() => {
        if (ticket === request.current) setSearching(false);
      });
  };

  // Debounced search on typing (the first list loads when the popup first opens).
  useEffect(() => {
    if (!opened.current) return;
    const timer = setTimeout(() => search(query), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [query]);

  // Joined communities that arrive empty after the popup opened: offer the most subscribed.
  useEffect(() => {
    if (opened.current && postTo && noneJoined && results === null && !searching) search("");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the joined list settles
  }, [noneJoined]);

  const groups = useMemo<ChoiceGroup[]>(() => {
    const toChoices = (communities: readonly (CommunityRef & { subscribers?: number; detail?: string })[]): Choice[] =>
      communities.map((community) => ({ kind: "community", ...community }));
    const list: ChoiceGroup[] = typing
      ? [{ value: "found", items: toChoices(results ?? []) }]
      : [
          { value: "top", items: required ? [] : [nullChoice] },
          postTo && joined && joined.length > 0
            ? { value: "joined", items: toChoices(sortCommunitiesByTitle(joined)) }
            : wantsPopular
              ? { value: postTo ? "popular" : "found", items: toChoices(results ?? []) }
              : { value: "found", items: toChoices(suggestions ?? []) },
        ];
    // Keep the selection available (a preselected community the author never joined, or one from a search).
    if (selected === null) return list.filter((group) => group.items.length > 0);
    const key = choiceKey(selected);
    if (list.some((group) => group.items.some((item) => choiceKey(item) === key))) return list.filter((group) => group.items.length > 0);
    const withSelected = typing ? [...list, { value: "selected" as const, items: [selected] }] : list.map((group) => (group.value === "top" ? { ...group, items: [...group.items, selected] } : group));
    return withSelected.filter((group) => group.items.length > 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `selected` and `nullChoice` are derived from props
  }, [results, typing, value, suggestions, all, joined, wantsPopular, required]);

  const status = searching ? (
    <>
      <SpinnerIcon aria-hidden className="size-3.5 animate-spin" />
      {t("searching")}
    </>
  ) : failed ? (
    t("searchFailed")
  ) : typing ? null : joinedLoading ? (
    <>
      <SpinnerIcon aria-hidden className="size-3.5 animate-spin" />
      {t("loadingJoined")}
    </>
  ) : noneJoined ? (
    t("noJoined")
  ) : null;

  const groupLabel = (group: ChoiceGroup["value"]) => (group === "joined" ? t("yourCommunities") : group === "popular" ? t("popularCommunities") : undefined);

  return (
    <Combobox<Choice>
      items={groups}
      value={selected}
      filter={null}
      disabled={disabled}
      itemToStringLabel={(choice) => (choice.kind === "blog" ? (none?.label ?? t("myBlog")) : choice.kind === "all" ? (all?.label ?? "") : choice.title)}
      isItemEqualToValue={(item, current) => choiceKey(item) === choiceKey(current)}
      onOpenChange={(open) => {
        if (open && !opened.current) {
          opened.current = true;
          if (wantsPopular) search("");
        }
        if (!open) setQuery("");
      }}
      onInputValueChange={(text, details) => {
        // Only what the author types is a query; Base UI also writes the chosen label back into the
        // input (on close, after a pick, while arrowing), which must not turn into a search.
        if (TYPED_REASONS.has(details.reason)) setQuery(text);
      }}
      onValueChange={(choice) => {
        if (choice === null) return;
        onChange(choice.kind === "community" ? { name: choice.name, title: choice.title, url: choice.url, avatarUrl: choice.avatarUrl } : null);
      }}
    >
      <ComboboxInput
        id={id}
        placeholder={t("pickerPlaceholder")}
        triggerLabel={t("pickerOpen")}
        leading={selected ? <ChoicePicture choice={selected} account={none ? undefined : account} size="xs" /> : <ChoicePicture choice={ALL_CHOICE} account={undefined} size="xs" />}
        {...aria}
      />
      <ComboboxContent<ChoiceGroup> busy={searching || joinedLoading} status={status} empty={typing && !searching && !failed ? t("noMatches", { query: query.trim() }) : null}>
        {(group) => (
          <ComboboxGroup key={group.value} label={groupLabel(group.value)} items={group.items}>
            {(choice: Choice) => (
              <ComboboxItem key={choiceKey(choice)} value={choice}>
                <ChoicePicture choice={choice} account={none ? undefined : account} size="sm" />
                <span className="flex min-w-0 flex-col">
                  <span className="truncate font-medium">{choice.kind === "blog" ? (none?.label ?? t("myBlog")) : choice.kind === "all" ? all?.label : choice.title}</span>
                  <span className="truncate text-xs text-muted-foreground">
                    {choice.kind === "blog"
                      ? (none?.detail ?? t("myBlogDetail", { account: account ?? "" }))
                      : choice.kind === "all"
                        ? all?.detail
                        : (choice.detail ?? (choice.subscribers === undefined ? choice.name : t("members", { count: choice.subscribers })))}
                  </span>
                </span>
              </ComboboxItem>
            )}
          </ComboboxGroup>
        )}
      </ComboboxContent>
    </Combobox>
  );
}

/** A choice's picture: the author's avatar (blog), the communities icon (all, none), the community's. */
function ChoicePicture({ choice, account, size }: { choice: Choice; account: string | undefined; size: "xs" | "sm" }) {
  if (choice.kind === "community") return <CommunityAvatar community={choice} size={size} decorative />;
  if (choice.kind === "blog" && account) return <UserAvatar user={toUserRef(account)} size={size} decorative />;
  return (
    <span aria-hidden className={size === "xs" ? "grid size-[22px] shrink-0 place-items-center text-muted-foreground" : "grid size-8 shrink-0 place-items-center text-muted-foreground"}>
      <CommunitiesIcon className={size === "xs" ? "size-4" : "size-5"} />
    </span>
  );
}
