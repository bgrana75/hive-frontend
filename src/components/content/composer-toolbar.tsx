"use client";

import { useTranslations } from "next-intl";
import { Fragment } from "react";

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Toolbar, ToolbarButton, ToolbarSeparator } from "@/components/ui/toolbar";
import { shortcutAria, shortcutText, type MarkdownFormat, type Shortcut } from "@/lib/markdown-format";

import { COMPOSER_TOOLS, MENU_FORMAT_SHORTCUTS, TOOL_SETS, type ComposerToolId, type ToolAction, type ToolSet } from "./composer-tools";

export interface ComposerToolbarProps {
  set: ToolSet;
  disabled: boolean;
  /** Apple device: shortcuts are shown with ⌘. */
  mac: boolean;
  /** Runs a tool's action (a format from the bar or from its menu). */
  onAction: (action: ToolAction) => void;
  /** Tools of the set this composer does not offer (left out), or offers but not now (disabled). */
  toolState?: Partial<Record<ComposerToolId, "hidden" | "disabled">>;
}

/** The composer's formatting bar: the tools of `set` from THE tool config, in their groups. */
export function ComposerToolbar({ set, disabled, mac, onAction, toolState = {} }: ComposerToolbarProps) {
  const t = useTranslations("Composer");
  const keys = (shortcut: Shortcut | undefined) => (shortcut ? { text: shortcutText(shortcut, mac), aria: shortcutAria(shortcut, mac) } : undefined);

  const tool = (id: ComposerToolId) => {
    const { icon: Icon, action, ...rest } = COMPOSER_TOOLS[id];
    const shortcut = "shortcut" in rest ? rest.shortcut : undefined;
    if (action.kind === "menu") {
      return (
        <DropdownMenu key={id}>
          <ToolbarButton menuTrigger label={t(`tools.${id}`)} icon={<Icon />} disabled={disabled} />
          <DropdownMenuContent>
            {action.formats.map((format: MarkdownFormat) => {
              const menuShortcut = MENU_FORMAT_SHORTCUTS[format];
              return (
                <DropdownMenuItem key={format} onClick={() => onAction({ kind: "format", format })} aria-keyshortcuts={menuShortcut ? shortcutAria(menuShortcut, mac) : undefined}>
                  <span className="flex-1">{t(`tools.${format}`)}</span>
                  {menuShortcut ? <span className="text-xs text-muted-foreground">{shortcutText(menuShortcut, mac)}</span> : null}
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      );
    }
    return (
      <ToolbarButton key={id} label={t(`tools.${id}`)} icon={<Icon />} shortcut={keys(shortcut)} disabled={disabled || toolState[id] === "disabled"} onClick={() => onAction(action)} />
    );
  };

  return (
    <Toolbar label={t("toolbar")}>
      {TOOL_SETS[set]
        .map((group) => group.filter((id) => toolState[id] !== "hidden"))
        .filter((group) => group.length > 0)
        .map((group, index) => (
          <Fragment key={group.join()}>
            {index > 0 ? <ToolbarSeparator /> : null}
            {group.map(tool)}
          </Fragment>
        ))}
    </Toolbar>
  );
}
