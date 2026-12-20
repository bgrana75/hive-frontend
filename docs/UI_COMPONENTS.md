# UI components — the catalogue

> Read this before any UI work (CLAUDE.md §5). Update it in the same change that adds or alters a shared
> component. Every component here is shown in every state on **`/dev/ui`** (works in production builds,
> `noindex`).

## Rules that apply to all of them

- **Pages compose; they never style controls.** Sizes, colours and radii are variants and props. `className`,
  where a component accepts it, is for **placement only** (margin, flex, width).
- **Tokens only.** Colours come from the semantic utilities below; `pnpm lint` fails on palette classes
  (`bg-red-500`, `text-white`), arbitrary colours (`bg-[#fff]`), colour functions, bare hex strings and the
  `dark:` variant (`boundaries/raw-colours`).
- **One icon module**: `src/components/ui/icons.tsx`. Import icons by meaning (`LikeIcon`, `TipIcon`). `lucide-react`
  outside that file and inline `<svg>` are lint errors.
- **One class helper**: `import { cn } from "cn"` (the package shadcn generates against). There is no
  `@/lib/utils`; importing it, `clsx` or `tailwind-merge` is a lint error (`boundaries/cn-import`).
- **All text from `messages/en.json`.** Primitives read their own built-in strings (Close, Loading, Previous …) from
  the `UI` namespace; callers pass everything else as props.
- Raw `<input>`, `<select>`, `<textarea>`, `<button>` only inside `src/components/ui` (`boundaries/raw-form-elements`).
- Primitives are built on **Base UI** (`@base-ui/react`, shadcn's `base-nova` style), restyled to our tokens.

## Shapes and sizes (one place each)

| What | Value | Where to change it |
|---|---|---|
| Control height | md 40px (default, action rows, touch target), sm 36px (comments, dense rows) | `CONTROL_SIZE` in `src/components/ui/control.ts` |
| Control text | 14px (md), 13px (sm); text inputs 16px on phones (iOS zoom), 14px from `md` | `control.ts` |
| Text-entry surface | `border-input`, page background, focus ring, invalid border | `FIELD_SURFACE` in `control.ts` |
| Floating surfaces (menus, select lists) | 10px radius, 1px border, no shadow | `POPUP_SURFACE`, `MENU_ITEM` in `src/components/ui/popup.ts` |
| Radius scale | `--radius` 10px: `rounded-lg` 10px (fields, menus, images), `rounded-xl` 14px (cards); pills `rounded-full` | `src/app/globals.css` |
| Focus | 2px outline in `--ring`, 2px offset, keyboard only (`focus-ring` utility) | `src/app/globals.css` |
| Font | Inter via `next/font/google` (`--font-inter` → `font-sans`) | `src/app/layout.tsx` |

## Themes

A theme is only CSS variables on `<html data-theme="night|light">`, in `src/app/globals.css`. Night is the default
(also with no attribute). Components never know the active theme.

Switching: `src/components/theme/`. An inline script in `<head>` (`ThemeScript`) applies the stored choice
(`localStorage["theme"]`) before the first paint; `ThemeSync` re-applies it after React's dev-only Strict Mode
remount; `useTheme()` (`useSyncExternalStore`) reads and sets it; `ThemeSwitcher` is the Night / Light pill switch.
This is the pattern of the version-matched Next.js guide `app/guides/preventing-flash-before-hydration.md`. It reads
no cookies, so pages stay static under `cacheComponents`. (A strict CSP later needs a nonce for the script.)

### Tokens and measured contrast (WCAG 2.x relative luminance)

| Token (utility) | Night | Light | Used for |
|---|---|---|---|
| `background` | `#0E1116` | `#F3F4F6` | page; field fill; chips (`muted`) |
| `card` / `popover` / `secondary` | `#171B22` | `#FFFFFF` | cards, menus, dialogs, selected pill |
| `foreground` / `*-foreground` | `#E8EAED` | `#14171C` | text |
| `muted-foreground` | `#9AA3B2` | `#555C69` | secondary text, quiet actions, placeholders |
| `accent` | `#222834` | `#E9ECF0` | hover, highlighted menu row, skeleton (**new, not in UI_DESIGN.md**) |
| `primary` / `primary-foreground` | `#E8EAED` / `#0E1116` | `#14171C` / `#F3F4F6` | primary button: text colour as background, page colour as label |
| `border` | `#2A303B` | `#E2E5EA` | decorative 1px borders |
| `input` | `#5F6878` | `#868D99` | form-field, checkbox, radio, switch boundaries (**new**) |
| `ring` | `#9AA3B2` | `#555C69` | focus outline |
| `destructive` | `#FF8A80` | `#B91C1C` | error text and borders (**new**) |
| `like` / `like-surface` / `like-border` / `like-foreground` | `#FF7A96` / `#2A1620` / `#5A2636` / `#0E1116` | `#BE123C` / `#FFF1F3` / `#F9C6D0` / `#FFFFFF` | the heart pill, filled when pressed |
| `payout` | `#5BD08A` | `#166534` | payout amount; pressed upvote |
| `overlay` | black 60% | `#14171C` 40% | dialog backdrop |

| Pair (text on background) | Night | Light |
|---|---|---|
| foreground on page / card / accent | 15.69 / 14.32 / 12.26 | 16.32 / 17.96 / 15.16 |
| muted-foreground on page / card / accent | 7.43 / 6.79 / 5.81 | 6.11 / 6.73 / 5.68 |
| primary label on primary (and tooltip text) | 15.69 | 16.32 |
| like on like-surface / card / page / accent | 6.87 / 6.97 / 7.63 / 5.96 | 5.72 / 6.29 / 5.71 / 5.30 |
| like-foreground on like (pressed) | 7.63 | 6.29 |
| payout on card / page | 8.91 / 9.76 | 7.13 / 6.48 |
| destructive on card / page | 7.56 / 8.28 | 6.47 / 5.88 |
| ring vs card / page (non-text, needs 3:1) | 6.79 / 7.43 | 6.73 / 6.11 |
| input boundary vs card / page (non-text, needs 3:1) | 3.07 / 3.37 | 3.34 / 3.04 |
| border vs card (decorative, exempt) | 1.30 | 1.26 |

Every text pair passes 4.5:1; every UI boundary that identifies a control passes 3:1. All UI_DESIGN.md values pass
unchanged.

## Primitives — `src/components/ui`

| Component | File | Props / variants | Use it for | Not for |
|---|---|---|---|---|
| `Button` | `button.tsx` | `variant`: `primary` · `secondary` · `ghost` (· `like`, `like-quiet`: LikeButton only). `size`: `md` · `sm` · `icon` · `icon-sm`. Icon sizes **require** `label` (type error otherwise). `loading` (spinner, keeps label, blocks clicks, stays focusable), `disabled`, `aria-pressed` for toggles. Links: `nativeButton={false} render={<Link href=… />}`. | Every clickable action | Plain inline text links (use `<a>`/`Link`) |
| `Input` | `input.tsx` | native input props | Bare single-line entry inside a custom layout | Forms: use `TextField` |
| `Textarea` | `textarea.tsx` | native textarea props; grows with content | Bare multi-line entry | Forms: use `TextareaField` |
| `SearchBox` | `search-box.tsx` | `label` (required, visually hidden), input props | Header and list search | Other text entry |
| `Select`, `SelectTrigger`, `SelectValue`, `SelectContent`, `SelectItem`, `SelectGroup` (`label`), `SelectSeparator` | `select.tsx` | Base UI Select; `items` on `Select` maps values to labels | A choice from a list in a popup | Forms: use `SelectField`. 2–4 visible options: `RadioGroupField` |
| `Checkbox` | `checkbox.tsx` | Base UI Checkbox props | Inside custom rows | Forms: `CheckboxField` |
| `RadioGroup`, `RadioGroupItem` | `radio-group.tsx` | Base UI props | Custom radio layouts | Forms: `RadioGroupField` |
| `Switch` | `switch.tsx` | Base UI props | Settings that apply at once | Choices submitted with a form (use a checkbox) |
| `Label` | `label.tsx` | label props | Field wrappers | Forms (wrappers render it) |
| `Badge` | `badge.tsx` | `variant`: `muted` · `outline` · `primary`; `size`: `sm` (via-app) · `md` (tags); `render` for links | Small pill labels: "via Waves", tags, counts | Actions (use `Button`) |
| `Tabs`, `TabsList`, `TabsTrigger` (`size` md/sm), `TabsContent` | `tabs.tsx` | Base UI Tabs; panels optional | The pill sort/feed bar (Best/Hot/New/Top); the theme switch | Site navigation between pages (app shell, task 0.4) |
| `Card`, `CardTitle`, `CardDescription` | `card.tsx` | `as`: div · article · section · aside; `padding`: `md` (16/18px) · `lg` (22/24px, post page) · `none` | Feed items, sidebar boxes, form panels | Popups (they have their own surface) |
| `Avatar` | `avatar.tsx` | `name` (required: alt text and initials), `src`, `size`: `xs` 22 · `sm` 32 · `md` 40 · `lg` 44, `decorative` | Any picture of an account or community | — (entity components such as `UserAvatar` will wrap it) |
| `Dialog`, `DialogTrigger`, `DialogContent`, `DialogHeader`, `DialogTitle`, `DialogDescription`, `DialogFooter`, `DialogClose` | `dialog.tsx` | Base UI Dialog; close button built in | Short tasks that need focus (tip, confirm) | Long forms or pages |
| `Toaster`, `toast` | `toast.tsx` | Sonner; `toast()`, `toast.success()`, `toast.error()` from client code | Brief confirmation after an action | Errors the user must act on (show them in place) |
| `Tooltip`, `TooltipTrigger`, `TooltipContent` | `tooltip.tsx` | Base UI; `TooltipProvider` is in the root layout | Extra hints on hover/focus | The only label of anything (touch has no hover) |
| `DropdownMenu`, `DropdownMenuTrigger`, `DropdownMenuContent`, `DropdownMenuItem` (`destructive`), `DropdownMenuGroup` (`label`), `DropdownMenuCheckboxItem`, `DropdownMenuSeparator` | `dropdown-menu.tsx` | Base UI Menu | "More" menus, account menu | Choosing a form value (use Select) |
| `Skeleton` | `skeleton.tsx` | `className` for its size | Loading placeholders shaped like the content | Spinners for whole pages |
| `Spinner` | `spinner.tsx` | — (announces "Loading") | Small in-place waits | Button loading (use `loading`) |
| `EmptyState` | `empty.tsx` | `title`, `description`, `icon`, `action` | Every list or view with nothing to show | Errors |
| `Pagination` | `pagination.tsx` | `previousHref`, `nextHref`, `status` | URL-based lists (search, profile tabs) | Feeds |
| `LoadMore` | `load-more.tsx` | `onLoadMore`, `loading`, `done` | The end of a feed | URL-based paging |
| `Separator` | `separator.tsx` | `orientation` | Dividing content inside a card | Card edges (cards have borders) |
| Icons | `icons.tsx` | named by meaning; `IconComponent` type | Every icon | — |

## Field wrappers — `src/components/form`

Each renders label, control, hint and error, and wires `id`, `aria-describedby` (hint and error) and `aria-invalid`.
Forms use these, never `Label` + control by hand. Shared parts (`useFieldIds`, `StackedField`, `FieldHint`,
`FieldError`) are in `field-parts.tsx`.

| Component | File | Props | Notes |
|---|---|---|---|
| `TextField` | `text-field.tsx` | `label`, `hint?`, `error?`, `required?`, input props | Required fields show `*` (from messages) |
| `TextareaField` | `textarea-field.tsx` | same, textarea props | |
| `SelectField` | `select-field.tsx` | `label`, `hint?`, `error?`, `options: {value,label}[]`, `placeholder?`, Select props | Trigger is labelled with `aria-labelledby` |
| `CheckboxField`, `SwitchField` | `choice-field.tsx` | `label`, `hint?`, `error?`, control props | Label wraps the control (Base UI's labelling); 40px row |
| `RadioGroupField` | `radio-group-field.tsx` | `label`, `hint?`, `error?`, `options`, RadioGroup props | |

## Product components (presentational: no data fetching, no chain calls)

They take plain props; the parent owns state and calls the chain. They work in server and client trees; callbacks
mean the parent is a Client Component.

| Component | File | Props | Use / not |
|---|---|---|---|
| `LikeButton` | `src/components/like/like-button.tsx` | `liked`, `count` (number, shown compact: 1.2K), `onToggle`, `pending` (ignores clicks, stays focusable, `aria-busy`), `size` md (tinted pill) / sm (comments). `aria-pressed`; name "Like 86". | The heart only. Never next to or inside the vote badge |
| `VoteBadge` | `src/components/vote/vote-badge.tsx` | `amount` (formatted by the domain), `paidOut` (only the final amount), `vote` up/down/null (pressed arrow: payout / destructive colour), `onUpvote`, `onDownvote`, `pending`, `size` md/sm | The Hive vote. Its own bordered group, "Hive vote" |
| `TipButton` | `src/components/wallet/tip-button.tsx` | `onTip`, `size` md (icon + label) / sm (label) | Always shown, before and after payout |
| `ActionBar` | `src/components/content/action-bar.tsx` | `variant`: `card` (feed card and post page: like, comments, tip, save, share) · `snap` (share icon only) · `comment` (compact like, Reply, Tip, compact vote); `like`, `replies` {count, href?, onReply?}, `vote`, `onTip`, `save` {saved, onToggle}, `onShare` | The one action row for posts, snaps and comments. Vote badge always at the far end; wraps on narrow screens (on phones save/share become icon-only so the row is two lines) |

## Pure helpers — `src/lib`

| Helper | File | Does |
|---|---|---|
| `formatCount(value, locale)` | `format-count.ts` | Exact below 1,000, compact above ("1.2K"); negatives/NaN → 0. Tested. |
| `initials(name)` | `initials.ts` | Up to two initials for avatar fallbacks. Tested. |

## Tests

Vitest, `*.test.tsx` next to the component, first line `// @vitest-environment jsdom`, rendered with
`renderWithIntl` from `src/test/render.tsx` (real English messages). Covered: LikeButton toggle/pressed/pending,
VoteBadge open/pressed/paid-out, field error wiring, the theme head script.
