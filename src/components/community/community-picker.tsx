"use client";

import { useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState } from "react";

import { UserAvatar } from "@/components/user/user-avatar";
import { Combobox, ComboboxContent, ComboboxInput, ComboboxItem } from "@/components/ui/combobox";
import { CommunitiesIcon, SpinnerIcon } from "@/components/ui/icons";
import type { CommunityRef, CommunitySummary } from "@/domain/community/community";
import { findCommunities } from "@/domain/community/community.actions";
import { toUserRef } from "@/domain/user/user";

import { CommunityAvatar } from "./community-avatar";

/** Wait this long after the last keystroke before searching. */
const SEARCH_DELAY_MS = 250;

/** A community the picker offers before typing, with its second line ("12 snaps", "Joined"). */
export type CommunitySuggestion = CommunityRef & { detail: string };

/** The null choice: the author's own blog (where a post goes), or everything (a filter). */
type Choice =
  | { kind: "blog" }
  | { kind: "all" }
  | ({ kind: "community" } & CommunityRef & { subscribers?: number; detail?: string });

const choiceKey = (choice: Choice) => (choice.kind === "community" ? choice.name : choice.kind);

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
        all?: undefined;
        suggestions?: undefined;
      }
    | {
        /** A filter: null is "all", with this label and second line. */
        all: { label: string; detail: string };
        account?: undefined;
        /** What the list offers before typing (instead of the most subscribed communities). */
        suggestions?: readonly CommunitySuggestion[];
      }
  );

/**
 * One community from a searchable list, built on the shared Combobox (keyboard, pointer and touch
 * alike). Typing searches by name or title (our community mirror, `findCommunities`).
 * - "Post to" (`account`): the author's own blog first; before typing, the most subscribed communities.
 * - A filter (`all`): "All communities" first; before typing, `suggestions` (or the most subscribed).
 */
export function CommunityPicker({ account, all, suggestions, value, onChange, id, disabled, ...aria }: CommunityPickerProps) {
  const t = useTranslations("PostComposer");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<CommunitySummary[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [searching, setSearching] = useState(false);
  const opened = useRef(false);
  const request = useRef(0);

  const nullChoice: Choice = all ? { kind: "all" } : { kind: "blog" };
  const selected: Choice = value === null ? nullChoice : { kind: "community", ...value };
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

  const items = useMemo<Choice[]>(() => {
    const typing = query.trim() !== "";
    const offered = !typing && suggestions ? suggestions : (results ?? []);
    const found: Choice[] = offered.map((community) => ({ kind: "community", ...community }));
    const list = typing ? found : [nullChoice, ...found];
    // Keep the selection available while new results stream in.
    return list.some((item) => choiceKey(item) === choiceKey(selected)) ? list : [...list, selected];
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `selected` and `nullChoice` are derived from props
  }, [results, query, value, suggestions, all]);

  const status = searching ? (
    <>
      <SpinnerIcon aria-hidden className="size-3.5 animate-spin" />
      {t("searching")}
    </>
  ) : failed ? (
    t("searchFailed")
  ) : null;

  return (
    <Combobox<Choice>
      items={items}
      value={selected}
      filter={null}
      disabled={disabled}
      itemToStringLabel={(choice) => (choice.kind === "blog" ? t("myBlog") : choice.kind === "all" ? (all?.label ?? "") : choice.title)}
      isItemEqualToValue={(item, current) => choiceKey(item) === choiceKey(current)}
      onOpenChange={(open) => {
        if (open && !opened.current) {
          opened.current = true;
          if (!suggestions) search("");
        }
        if (!open) setQuery("");
      }}
      onInputValueChange={(text, details) => {
        if (details.reason !== "item-press") setQuery(text);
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
        leading={<ChoicePicture choice={selected} account={account} size="xs" />}
        {...aria}
      />
      <ComboboxContent<Choice>
        busy={searching}
        status={status}
        empty={query.trim() !== "" && !searching && !failed ? t("noMatches", { query: query.trim() }) : null}
      >
        {(choice) => (
          <ComboboxItem key={choiceKey(choice)} value={choice}>
            <ChoicePicture choice={choice} account={account} size="sm" />
            <span className="flex min-w-0 flex-col">
              <span className="truncate font-medium">
                {choice.kind === "blog" ? t("myBlog") : choice.kind === "all" ? all?.label : choice.title}
              </span>
              <span className="truncate text-xs text-muted-foreground">
                {choice.kind === "blog"
                  ? t("myBlogDetail", { account: account ?? "" })
                  : choice.kind === "all"
                    ? all?.detail
                    : (choice.detail ?? (choice.subscribers === undefined ? choice.name : t("members", { count: choice.subscribers })))}
              </span>
            </span>
          </ComboboxItem>
        )}
      </ComboboxContent>
    </Combobox>
  );
}

/** A choice's picture: the author's avatar (blog), the communities icon (all), the community's. */
function ChoicePicture({ choice, account, size }: { choice: Choice; account: string | undefined; size: "xs" | "sm" }) {
  if (choice.kind === "community") return <CommunityAvatar community={choice} size={size} decorative />;
  if (choice.kind === "blog" && account) return <UserAvatar user={toUserRef(account)} size={size} decorative />;
  return (
    <span aria-hidden className={size === "xs" ? "grid size-[22px] shrink-0 place-items-center text-muted-foreground" : "grid size-8 shrink-0 place-items-center text-muted-foreground"}>
      <CommunitiesIcon className={size === "xs" ? "size-4" : "size-5"} />
    </span>
  );
}
