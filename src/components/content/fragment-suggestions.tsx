"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";

import { useSearchSuggestions } from "@/components/search/use-search-suggestions";
import { TopicSign } from "@/components/topic/topic-row";
import { SuggestionList, suggestionOptionId } from "@/components/ui/suggestion-list";
import { UserAvatar } from "@/components/user/user-avatar";
import type { PersonResult } from "@/domain/user/user-directory";
import type { TopicResult } from "@/domain/post/topic-directory";
import { acceptFragment, fragmentAt, type Fragment, type TextEdit } from "@/lib/markdown-format";

import { caretPosition } from "./caret-position";

/** Height of one option and the list's padding, for placing the list before it renders. */
const OPTION_HEIGHT = 36;
const LIST_PADDING = 8;
const GAP = 4;
/** The list's width (`w-72`), to keep it inside the field. */
const LIST_WIDTH = 288;

type Option = { value: string; person?: PersonResult; topic?: TopicResult };

export interface FragmentSuggestions {
  /** Call on every change of the field's text or caret (change, select, click, key up). */
  track: () => void;
  /** The field lost focus: the list closes until the caret moves again. */
  close: () => void;
  /** The field's key handler, first: true when it used the key (arrows, Enter, Tab, Escape while the list is open). */
  onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => boolean;
  /** For the field: `aria-controls`, `aria-activedescendant`, `aria-autocomplete`. */
  fieldProps: { "aria-autocomplete": "list"; "aria-controls"?: string; "aria-activedescendant"?: string };
  /** The list, to render inside the field's (relative) frame; null when closed. */
  list: React.ReactNode;
}

/**
 * @mention and #tag suggestions for the composer's field: the fragment at the caret (`fragmentAt`,
 * pure), people or topics for it from the ONE suggestion client (debounced, cancelled when stale,
 * nothing below two characters), a list under the caret (above it when the space below, to the
 * bottom of the visible screen, is too small: a phone's keyboard). While it is open, Up / Down move,
 * Enter or Tab accept, Escape closes it for this fragment and leaves the text alone; accepting goes
 * through `apply` (the field's undo-keeping edit). When it is closed no key is taken.
 */
export function useFragmentSuggestions({
  value,
  field,
  apply,
}: {
  value: string;
  field: RefObject<HTMLTextAreaElement | null>;
  apply: (edit: TextEdit) => void;
}): FragmentSuggestions {
  const t = useTranslations("Composer.suggest");
  const search = useTranslations("Search");
  const format = useFormatter();
  const listId = useId();
  const [caret, setCaret] = useState<[number, number] | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [highlight, setHighlight] = useState<{ query: string; index: number }>({ query: "", index: 0 });
  const listRef = useRef<HTMLUListElement>(null);

  const fragment: Fragment | null = caret ? fragmentAt(value, caret[0], caret[1]) : null;
  const fragmentKey = fragment ? `${fragment.kind}:${fragment.start}` : null;
  const wanted = fragment !== null && fragmentKey !== dismissed;
  const { suggestions } = useSearchSuggestions(wanted ? fragment.query : null);
  const options: Option[] = !wanted
    ? []
    : fragment.kind === "mention"
      ? (suggestions?.people ?? []).map((person) => ({ value: person.name, person }))
      : (suggestions?.topics ?? []).map((topic) => ({ value: topic.tag, topic }));
  const open = wanted && options.length > 0;
  const active = open && highlight.query === fragment.query ? Math.min(highlight.index, options.length - 1) : 0;

  useLayoutEffect(() => {
    const element = field.current;
    const list = listRef.current;
    if (!open || !element || !list || !fragment) return;
    const at = caretPosition(element, fragment.start);
    const height = options.length * OPTION_HEIGHT + LIST_PADDING;
    const below = at.top + at.lineHeight + GAP;
    // The bottom of what is visible: above a phone's on-screen keyboard.
    const viewport = window.visualViewport;
    const visibleBottom = viewport ? viewport.offsetTop + viewport.height : window.innerHeight;
    const fieldTop = element.getBoundingClientRect().top;
    const roomBelow = visibleBottom - (fieldTop + below);
    const top = roomBelow < height && at.top - height - GAP > -fieldTop ? at.top - height - GAP : below;
    const left = Math.max(0, Math.min(at.left, element.clientWidth - LIST_WIDTH));
    // Placed on the element itself (a DOM measurement, not React state).
    Object.assign(list.style, { top: `${top}px`, left: `${left}px`, visibility: "visible" });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- placed again whenever the text, caret or list changes
  }, [open, value, caret?.[0], options.length]);

  const track = () => {
    const element = field.current;
    if (element) setCaret([element.selectionStart, element.selectionEnd]);
  };

  const accept = (index: number) => {
    const option = options[index];
    if (!fragment || !option) return;
    apply(acceptFragment(value, fragment, option.value));
    setDismissed(null);
    track();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    if (!open || event.metaKey || event.ctrlKey || event.altKey) return false;
    const move = (step: number) => setHighlight({ query: fragment.query, index: (active + step + options.length) % options.length });
    switch (event.key) {
      case "ArrowDown":
        move(1);
        break;
      case "ArrowUp":
        move(-1);
        break;
      case "Enter":
      case "Tab":
        if (event.shiftKey) return false;
        accept(active);
        break;
      case "Escape":
        // Closes the list only, not a dialog the composer sits in.
        event.stopPropagation();
        setDismissed(fragmentKey);
        break;
      default:
        return false;
    }
    event.preventDefault();
    return true;
  };

  const items = options.map((option) => ({
    key: option.value,
    content: option.person ? (
      <>
        <UserAvatar user={option.person} size="xs" decorative />
        <span className="font-medium">@{option.person.name}</span>
        {option.person.displayName !== option.person.name ? <span className="truncate text-muted-foreground">{option.person.displayName}</span> : null}
      </>
    ) : option.topic ? (
      <>
        <TopicSign size="sm" />
        <span className="font-medium">#{option.topic.tag}</span>
        <span className="ml-auto text-xs text-muted-foreground tabular-nums">{search("topic.posts", { count: option.topic.posts, formatted: format.number(option.topic.posts) })}</span>
      </>
    ) : null,
  }));

  return {
    track,
    close: () => setCaret(null),
    onKeyDown,
    fieldProps: {
      "aria-autocomplete": "list",
      "aria-controls": open ? listId : undefined,
      "aria-activedescendant": open ? suggestionOptionId(listId, active) : undefined,
    },
    list: open ? (
      <SuggestionList
        id={listId}
        label={fragment.kind === "mention" ? t("people") : t("topics")}
        items={items}
        active={active}
        onPick={accept}
        ref={listRef}
        style={{ top: 0, left: 0, visibility: "hidden" }}
      />
    ) : null,
  };
}
