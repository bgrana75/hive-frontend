import {
  BoldIcon,
  BulletListIcon,
  CenterIcon,
  CodeBlockIcon,
  HeadingIcon,
  ImageIcon,
  InlineCodeIcon,
  InsertImageIcon,
  InsertVideoIcon,
  ItalicIcon,
  LinkIcon,
  NumberedListIcon,
  QuoteIcon,
  RuleIcon,
  StrikethroughIcon,
  TableIcon,
  type IconComponent,
} from "@/components/ui/icons";
import type { MarkdownFormat, Shortcut } from "@/lib/markdown-format";

/**
 * THE composer tool config: every tool once (what it does, its icon, its shortcut), and which
 * tools each kind of composer shows. Posts get the full set; comments, replies and snaps the
 * compact one. Adding a tool, or moving one between sets, is an edit here only.
 */

/** What pressing a tool does: a text format, or a tool with its own step. */
export type ToolAction =
  | { kind: "format"; format: MarkdownFormat }
  /** A menu of formats (the heading levels). */
  | { kind: "menu"; formats: MarkdownFormat[] }
  /** The link dialog. */
  | { kind: "link" }
  /** The image dialog: upload, or an address with a description and position. */
  | { kind: "image" }
  /** The file picker straight away (compact composers). */
  | { kind: "upload" }
  /**
   * A video to 3Speak (docs/AUTH.md §9 "Video uploads"): a Short in the snap composer, a long video in
   * Create post. Shown only where the composer is given a video upload and the site offers it.
   */
  | { kind: "video" }
  | { kind: "table" };

export interface ComposerTool {
  icon: IconComponent;
  action: ToolAction;
  shortcut?: Shortcut;
}

export const COMPOSER_TOOLS = {
  heading: { icon: HeadingIcon, action: { kind: "menu", formats: ["heading2", "heading3"] } },
  bold: { icon: BoldIcon, action: { kind: "format", format: "bold" }, shortcut: { code: "KeyB" } },
  italic: { icon: ItalicIcon, action: { kind: "format", format: "italic" }, shortcut: { code: "KeyI" } },
  strike: { icon: StrikethroughIcon, action: { kind: "format", format: "strike" }, shortcut: { code: "KeyX", shift: true } },
  link: { icon: LinkIcon, action: { kind: "link" }, shortcut: { code: "KeyK" } },
  image: { icon: InsertImageIcon, action: { kind: "image" } },
  uploadImage: { icon: ImageIcon, action: { kind: "upload" } },
  video: { icon: InsertVideoIcon, action: { kind: "video" } },
  quote: { icon: QuoteIcon, action: { kind: "format", format: "quote" }, shortcut: { code: "Period", shift: true } },
  bulletList: { icon: BulletListIcon, action: { kind: "format", format: "bulletList" }, shortcut: { code: "Digit8", shift: true } },
  numberedList: { icon: NumberedListIcon, action: { kind: "format", format: "numberedList" }, shortcut: { code: "Digit7", shift: true } },
  code: { icon: InlineCodeIcon, action: { kind: "format", format: "code" }, shortcut: { code: "KeyE" } },
  codeBlock: { icon: CodeBlockIcon, action: { kind: "format", format: "codeBlock" } },
  table: { icon: TableIcon, action: { kind: "table" } },
  rule: { icon: RuleIcon, action: { kind: "format", format: "rule" } },
  center: { icon: CenterIcon, action: { kind: "format", format: "center" } },
} as const satisfies Record<string, ComposerTool>;

export type ComposerToolId = keyof typeof COMPOSER_TOOLS;

/** Shortcuts of the formats inside a menu (the heading levels: Ctrl+Alt+2 / 3, as in word processors). */
export const MENU_FORMAT_SHORTCUTS: Readonly<Partial<Record<MarkdownFormat, Shortcut>>> = {
  heading2: { code: "Digit2", alt: true },
  heading3: { code: "Digit3", alt: true },
};

export type ToolSet = "full" | "compact";

/** The tools of each set, in groups (a separator between groups). */
export const TOOL_SETS: Readonly<Record<ToolSet, readonly (readonly ComposerToolId[])[]>> = {
  full: [
    ["heading", "bold", "italic", "strike"],
    ["link", "image", "video", "quote", "bulletList", "numberedList"],
    ["code", "codeBlock", "table", "rule", "center"],
  ],
  compact: [
    ["bold", "italic", "link", "quote"],
    ["bulletList", "code", "uploadImage", "video"],
  ],
};
