"use client";

import type { CSSProperties, ReactNode, Ref } from "react";

import { MENU_ITEM, POPUP_SURFACE } from "@/components/ui/popup";

export interface SuggestionItem {
  key: string;
  content: ReactNode;
}

export type SuggestionListProps = {
  /** The list's id: the text field points at it (`aria-controls`) and at the active option (`optionId`). */
  id: string;
  label: string;
  items: readonly SuggestionItem[];
  /** The highlighted option (the field's keys move it). */
  active: number;
  onPick: (index: number) => void;
  /** Placement only (absolute position inside the field's frame). */
  style?: CSSProperties;
  ref?: Ref<HTMLUListElement>;
};

/** The id of option `index` of list `id`, for the field's `aria-activedescendant`. */
export const suggestionOptionId = (id: string, index: number) => `${id}-option-${index}`;

/**
 * Suggestions for what is being typed in a text field, floating next to it. Focus stays in the
 * field (options are never focused; the field's arrow keys move `active` and it names the active
 * option with `aria-activedescendant`); a press picks without taking focus from the field.
 */
export function SuggestionList({ id, label, items, active, onPick, style, ref }: SuggestionListProps) {
  return (
    <ul ref={ref} id={id} role="listbox" aria-label={label} data-slot="suggestion-list" className={`absolute z-20 w-72 max-w-full ${POPUP_SURFACE}`} style={style}>
      {items.map((item, index) => (
        <li
          key={item.key}
          id={suggestionOptionId(id, index)}
          role="option"
          aria-selected={index === active}
          data-highlighted={index === active ? "" : undefined}
          className={MENU_ITEM}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onPick(index)}
        >
          {item.content}
        </li>
      ))}
    </ul>
  );
}
