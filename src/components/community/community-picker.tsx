"use client";

import { useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState } from "react";

import { UserAvatar } from "@/components/user/user-avatar";
import { Combobox, ComboboxContent, ComboboxInput, ComboboxItem } from "@/components/ui/combobox";
import { SpinnerIcon } from "@/components/ui/icons";
import type { CommunityRef, CommunitySummary } from "@/domain/community/community";
import { findCommunities } from "@/domain/community/community-search.actions";
import { toUserRef } from "@/domain/user/user";

import { CommunityAvatar } from "./community-avatar";

/** Wait this long after the last keystroke before searching. */
const SEARCH_DELAY_MS = 250;

/** Where a post goes: the author's own blog, or a community. */
type Choice = { kind: "blog" } | ({ kind: "community" } & CommunityRef & { subscribers?: number });

const BLOG: Choice = { kind: "blog" };
const choiceKey = (choice: Choice) => (choice.kind === "blog" ? "blog" : choice.name);

export type CommunityPickerProps = {
  /** The author: "My blog" shows their name and picture. */
  account: string;
  /** The chosen community, or null for the author's blog. */
  value: CommunityRef | null;
  onChange: (community: CommunityRef | null) => void;
  /** id for the label's `htmlFor`. */
  id?: string;
  disabled?: boolean;
  "aria-describedby"?: string;
};

/**
 * "Post to": the author's own blog first, then communities, searched by name or title as the
 * user types (our community mirror, `findCommunities`); before typing, the most subscribed ones.
 * Built on the shared Combobox; works the same with keyboard, pointer and touch.
 */
export function CommunityPicker({ account, value, onChange, id, disabled, ...aria }: CommunityPickerProps) {
  const t = useTranslations("PostComposer");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<CommunitySummary[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [searching, setSearching] = useState(false);
  const opened = useRef(false);
  const request = useRef(0);

  const selected: Choice = value === null ? BLOG : { kind: "community", ...value };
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
    const found: Choice[] = (results ?? []).map((community) => ({ kind: "community", ...community }));
    const list = query.trim() === "" ? [BLOG, ...found] : found;
    // Keep the selection available while new results stream in.
    return list.some((item) => choiceKey(item) === choiceKey(selected)) ? list : [...list, selected];
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `selected` is derived from `value`
  }, [results, query, value]);

  const status = searching ? (
    <>
      <SpinnerIcon aria-hidden className="size-3.5 animate-spin" />
      {t("searching")}
    </>
  ) : failed ? (
    t("searchFailed")
  ) : query.trim() === "" && results !== null ? (
    t("suggestions")
  ) : null;

  return (
    <Combobox<Choice>
      items={items}
      value={selected}
      filter={null}
      disabled={disabled}
      itemToStringLabel={(choice) => (choice.kind === "blog" ? t("myBlog") : choice.title)}
      isItemEqualToValue={(item, current) => choiceKey(item) === choiceKey(current)}
      onOpenChange={(open) => {
        if (open && !opened.current) {
          opened.current = true;
          search("");
        }
        if (!open) setQuery("");
      }}
      onInputValueChange={(text, details) => {
        if (details.reason !== "item-press") setQuery(text);
      }}
      onValueChange={(choice) => {
        if (choice === null) return;
        onChange(choice.kind === "blog" ? null : { name: choice.name, title: choice.title, url: choice.url, avatarUrl: choice.avatarUrl });
      }}
    >
      <ComboboxInput
        id={id}
        placeholder={t("pickerPlaceholder")}
        triggerLabel={t("pickerOpen")}
        leading={
          selected.kind === "blog" ? (
            <UserAvatar user={toUserRef(account)} size="xs" decorative />
          ) : (
            <CommunityAvatar community={selected} size="xs" decorative />
          )
        }
        {...aria}
      />
      <ComboboxContent<Choice>
        busy={searching}
        status={status}
        empty={query.trim() !== "" && !searching && !failed ? t("noMatches", { query: query.trim() }) : null}
      >
        {(choice) => (
          <ComboboxItem key={choiceKey(choice)} value={choice}>
            {choice.kind === "blog" ? (
              <UserAvatar user={toUserRef(account)} size="sm" decorative />
            ) : (
              <CommunityAvatar community={choice} size="sm" decorative />
            )}
            <span className="flex min-w-0 flex-col">
              <span className="truncate font-medium">{choice.kind === "blog" ? t("myBlog") : choice.title}</span>
              <span className="truncate text-xs text-muted-foreground">
                {choice.kind === "blog"
                  ? t("myBlogDetail", { account })
                  : choice.subscribers === undefined
                    ? choice.name
                    : t("members", { count: choice.subscribers })}
              </span>
            </span>
          </ComboboxItem>
        )}
      </ComboboxContent>
    </Combobox>
  );
}
