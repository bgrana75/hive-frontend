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
| `destructive` / `destructive-foreground` | `#FF8A80` / `#0E1116` | `#B91C1C` / `#FFFFFF` | error text and borders; a voted down arrow (filled) |
| `like` / `like-surface` / `like-border` / `like-foreground` | `#FF7A96` / `#2A1620` / `#5A2636` / `#0E1116` | `#BE123C` / `#FFF1F3` / `#F9C6D0` / `#FFFFFF` | the heart pill, filled when pressed |
| `payout` / `payout-foreground` | `#5BD08A` / `#0E1116` | `#166534` / `#FFFFFF` | payout amount; a voted up arrow (filled) |
| `overlay` | black 60% | `#14171C` 40% | dialog backdrop |

| Pair (text on background) | Night | Light |
|---|---|---|
| foreground on page / card / accent | 15.69 / 14.32 / 12.26 | 16.32 / 17.96 / 15.16 |
| muted-foreground on page / card / accent | 7.43 / 6.79 / 5.81 | 6.11 / 6.73 / 5.68 |
| primary label on primary (and tooltip text) | 15.69 | 16.32 |
| like on like-surface / card / page / accent | 6.87 / 6.97 / 7.63 / 5.96 | 5.72 / 6.29 / 5.71 / 5.30 |
| like-foreground on like (pressed) | 7.63 | 6.29 |
| payout on card / page | 8.91 / 9.76 | 7.13 / 6.48 |
| payout-foreground on payout (voted up arrow) | 9.76 | 7.13 |
| destructive-foreground on destructive (voted down arrow) | 8.28 | 6.47 |
| destructive on card / page | 7.56 / 8.28 | 6.47 / 5.88 |
| ring vs card / page (non-text, needs 3:1) | 6.79 / 7.43 | 6.73 / 6.11 |
| input boundary vs card / page (non-text, needs 3:1) | 3.07 / 3.37 | 3.34 / 3.04 |
| border vs card (decorative, exempt) | 1.30 | 1.26 |

Every text pair passes 4.5:1; every UI boundary that identifies a control passes 3:1. All UI_DESIGN.md values pass
unchanged.

## Primitives — `src/components/ui`

| Component | File | Props / variants | Use it for | Not for |
|---|---|---|---|---|
| `Button` | `button.tsx` | `variant`: `primary` · `secondary` · `ghost` (· `reaction`: a half of `ReactionControl` only, the group's colour with a tint of it on hover and while its list is open). `size`: `md` · `sm` · `icon` · `icon-sm` · `icon-lg` (56 px, the round floating "New snap" button on phones) · `tight` / `tight-sm` (control height, little padding: text inside a group that has its own edge, a reaction's count). Icon sizes **require** `label` (type error otherwise). `loading` (spinner, keeps label, blocks clicks, stays focusable), `disabled`, `aria-pressed` for toggles. Links: `nativeButton={false} render={<Link href=… />}`. | Every clickable action | Plain inline text links (use `<a>`/`Link`) |
| `Input` | `input.tsx` | native input props | Bare single-line entry inside a custom layout | Forms: use `TextField` |
| `FilePicker` | `file-picker.tsx` | `ref`, `accept`, `multiple`, `onFiles(files)` | The browser's file dialog without a visible control, opened by a Button (the composer's image tool); cleared after each pick | A visible file field |
| `Textarea` | `textarea.tsx` | native textarea props; grows with content; `size` md (from two lines) · lg (a tall writing area, 320px: a post's body) | Bare multi-line entry | Forms: use `TextareaField` |
| `Combobox`, `ComboboxInput` (`leading`, `triggerLabel` optional: without it there is no chevron button, as in the search box), `ComboboxContent` (`status`, `empty`, `busy`), `ComboboxItem`, `ComboboxGroup` (`label?`, `items`: a group of rows, labelled or not, with a divider above every group but the first) | `combobox.tsx` | Base UI Combobox; the input is the field pill with an optional picture on the left and a chevron; the list uses the popup surface, rows the menu-item style, a check on the chosen row. The list scrolls inside the popup past 24rem (about nine two-line rows; on phones up to 70dvh), never past the space available. Keep the root's `value` object stable between renders (memoise it): Base UI writes a new value's label back into the input, which wipes what is being typed | Choosing one value from a searchable list (the community picker) | Short fixed lists (Select) |
| `TagInput` | `tag-input.tsx` | `values`, `onAdd(text)`, `onRemove(value)`, `removeLabel(value)`, `full`, input props | Chips with a text entry: Enter, comma or space adds, Backspace removes the last, a pasted list goes to `onAdd` whole | Forms: use `TagsField` |
| `SearchBox` | `search-box.tsx` | `label` (required, visually hidden), input props | Header and list search (the communities directory filter) | Other text entry |
| `Collapsible` | `collapsible.tsx` | `title` (the trigger row), `children` (the panel), `defaultOpen` | A full-width disclosure row with a chevron: content a wide screen shows in its sidebar and a phone tucks away (the community page's "About community" panel) | Menus (DropdownMenu), dialogs |
| `Select`, `SelectTrigger`, `SelectValue`, `SelectContent`, `SelectItem`, `SelectGroup` (`label`), `SelectSeparator` | `select.tsx` | Base UI Select; `items` on `Select` maps values to labels | A choice from a list in a popup | Forms: use `SelectField`. 2–4 visible options: `RadioGroupField` |
| `Checkbox` | `checkbox.tsx` | Base UI Checkbox props | Inside custom rows | Forms: `CheckboxField` |
| `RadioGroup`, `RadioGroupItem` | `radio-group.tsx` | Base UI props | Custom radio layouts | Forms: `RadioGroupField` |
| `Switch` | `switch.tsx` | Base UI props | Settings that apply at once | Choices submitted with a form (use a checkbox) |
| `Label` | `label.tsx` | label props | Field wrappers | Forms (wrappers render it) |
| `Badge` | `badge.tsx` | `variant`: `muted` · `outline` · `primary`; `size`: `sm` (via-app) · `md` (tags); `render` for links | Small pill labels: "via Waves", tags, counts | Actions (use `Button`) |
| `Tabs`, `TabsList` (`overflow` wrap (default) / scroll: one line that scrolls sideways and keeps the selected pill in view, the search tabs on phones), `TabsTrigger` (`size` md/sm), `TabsContent` | `tabs.tsx` | Base UI Tabs; panels optional | The pill sort/feed bar (Hot/New, `PostSortTabs`); the theme switch | Site navigation between pages (use `nav.tsx`) |
| `NavPills` + `NavPill`, `NavList` + `NavListGroup` (`heading`) + `NavListItem` (`icon`, or `leading` for an entry with its own picture, e.g. a joined community's avatar), `TabBar` + `TabBarItem` (`badge?`: a `CountBadge` on the icon, read after the label) (`icon`), `NavTabs` + `NavTab` (link tabs in the Tabs pill look, scrolling sideways on phones: a profile's tabs) | `nav.tsx` | Next.js `Link` props plus `active` (sets `aria-current="page"`); containers take the `nav` `label` | Links between pages: the Posts / Snaps switch, the left navigation, the phone bottom tab bar | In-page view switches (use Tabs) |
| `Card`, `CardTitle`, `CardDescription` | `card.tsx` | `as`: div · article · section · aside; `padding`: `md` (16/18px) · `lg` (22/24px, post page) · `none`; `flushOnPhone` (with `padding="none"` only the radius and side borders go; below `sm`: edge to edge, no radius or side borders, 12px padding: the approved phone feed) | Feed items, sidebar boxes, form panels | Popups (they have their own surface) |
| `Avatar` | `avatar.tsx` | `name` (required: alt text and initials), `src`, `size`: `xs` 22 · `sm` 32 · `md` 40 · `lg` 44 · `xl` 64 (community and topic page headers) · `2xl` 88 (profile header), `decorative` | Any picture of an account or community | — (entity components such as `UserAvatar` will wrap it) |
| `Dialog`, `DialogTrigger`, `DialogContent` (`placement` center / sheet / top: a full-width panel from the top edge, the phone search sheet / adaptive), `DialogHeader`, `DialogTitle`, `DialogDescription`, `DialogFooter`, `DialogClose` | `dialog.tsx` | Base UI Dialog; close button built in | Short tasks that need focus (tip, confirm) | Long forms or pages |
| `Toaster`, `toast` | `toast.tsx` | Sonner; `toast()`, `toast.success()`, `toast.error()` from client code | Brief confirmation after an action | Errors the user must act on (show them in place) |
| `Popover`, `PopoverTrigger`, `PopoverClose`, `PopoverContent`, `PopoverTitle` | `popover.tsx` | Base UI Popover; content uses the popup surface, 320px wide (narrower on phones) | Small panels tied to one trigger | Menus (DropdownMenu), tasks needing focus (Dialog) |
| `PopoverSheet` | `popover.tsx` | `open`, `onOpenChange`, `anchor` (ref), `title`, `initialFocus?`, `finalFocus?` (refs), `children` | A controlled panel opened by a control: a popover against `anchor` from 640px, a bottom sheet (`DialogContent placement="sheet"`) on phones. The vote weight control; who voted / who liked | Menus; long tasks (Dialog) |
| `Slider` | `slider.tsx` | `value`, `onValueChange`, `min`, `max`, `step`, `label` (accessible name), `valueText` (read-out), `inputRef` (the focusable thumb); 40px touch area | A number in a range (vote weight) | Exact entry (use a field) |
| `Tooltip`, `TooltipTrigger`, `TooltipContent` | `tooltip.tsx` | Base UI; `TooltipProvider` is in the root layout | Extra hints on hover/focus | The only label of anything (touch has no hover) |
| `DropdownMenu`, `DropdownMenuTrigger`, `DropdownMenuContent`, `DropdownMenuItem` (`destructive`), `DropdownMenuGroup` (`label`), `DropdownMenuCheckboxItem`, `DropdownMenuSeparator` | `dropdown-menu.tsx` | Base UI Menu | "More" menus, account menu | Choosing a form value (use Select) |
| `useMediaQuery(query)`, `PHONE_QUERY` | `use-media-query.ts` | False on the server and while hydrating | Switching a component's variant by screen size (PopoverSheet) | Layout (use Tailwind breakpoints) |
| `Skeleton` | `skeleton.tsx` | `className` for its size | Loading placeholders shaped like the content | Spinners for whole pages |
| `Spinner` | `spinner.tsx` | — (announces "Loading") | Small in-place waits | Button loading (use `loading`) |
| `EmptyState` | `empty.tsx` | `title`, `description`, `icon`, `action` | Every list or view with nothing to show; the "not built yet" page (`NotBuiltPage`) | Errors |
| `ErrorState`, `ErrorBoundary` | `error-state.tsx` | `ErrorState`: `title`, `description`, `action` (`role="alert"`). `ErrorBoundary` (Next.js `catchError`): `title`, `description`; shows ErrorState with "Try again" when a child throws | Every data view's failure state: wrap the Suspense of a data view in `ErrorBoundary` | Empty results (EmptyState); errors after an action (toast) |
| `RelativeTime` | `relative-time.tsx` | `date` (ISO), `reference` (ISO "now" from the data, e.g. a feed page's `asOf`) | "5m ago" labels. Renders against `reference` on the server and while hydrating (no mismatch, cache-safe), then a shared browser clock ticking each minute. Words from `Time` messages; units from `relativeTime` in `src/lib` | Absolute dates |
| `Pagination` | `pagination.tsx` | `previousHref`, `nextHref`, `status` | URL-based lists (search, profile tabs) | Feeds |
| `LoadMore` | `load-more.tsx` | `onLoadMore`, `loading`, `done` | The end of a feed | URL-based paging |
| `QrCode` | `qr-code.tsx` | `value`, `label` (alt text); 220px, dark on white with a quiet zone in both themes | The HiveAuth login request (scannable by a phone) | Decoration |
| `CountBadge` | `count-badge.tsx` | `count`, `label` (sr-only text), `max` (99: "99+") | The unread pill on a nav icon (Alerts); renders nothing at 0 | Tags and labels (`Badge`) |
| `StatusNote` | `status-note.tsx` | `children` (the message); warning icon, muted surface, `role="status"`, `data-slot="status-note"` | A short in-place notice that a view is incomplete or degraded (notifications with a failed source, `DegradedNotice`) | Errors (`ErrorState`), confirmations (`toast`) |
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
| `AmountField` | `amount-field.tsx` | `label`, `hint?`, `error?`, `required?`, `maxAction?` {label, onMax}, input props | An amount as text (decimal keyboard on phones, no spinner) with an optional Max button; parsed only by `parseAmountInput` (never a float) |
| `ImageUrlField` | `image-url-field.tsx` | `label`, `hint?`, `error?`, `value`, `onValueChange`, `disabled?`, `maxLength?`, `placeholder?`, `upload?` | An image address with Upload beside it: paste a link, or pick a file that goes through the app's one image upload (`uploadImageFile`, the composer's route and error messages) and fills in its URL; logged out, Upload opens the login dialog. The upload's error shows as the field's error until the next try |
| `TagsField` | `tags-field.tsx` | `label`, `hint?`, `error?`, `required?`, `values`, `onChange`, `parse(text)` → `{ok, value}` / `{ok:false, message}` / null, `max`, `removeLabel`, `placeholder?`, `disabled?` | Post tags as chips. The caller's `parse` is the domain normaliser (`parsePostTag`); refused text stays in the entry with the reason; duplicates and anything past `max` are dropped |

## Product components (presentational: no data fetching, no chain calls)

They take plain props; the parent owns state and calls the chain. They work in server and client trees; callbacks
mean the parent is a Client Component.

| Component | File | Props | Use / not |
|---|---|---|---|
| `ReactionControl` | `src/components/content/reaction-control.tsx` | `tone` like · like-quiet · vote, `size` md/sm, `label` (group name), `active` (like filled), `busy`, `leading` / `trailing` (the action buttons), `divider`, `count` (what the count shows) + `countLabel` (its own name), `list` `{ open, onOpenChange, title, panel }` (without it the count is text), `title`, `onIntent`, `groupRef`, `children` | The ONE "action + count" control (built, not yet approved): two hit targets in one group, the action and a count button (`aria-haspopup="dialog"`) that opens who did it in a `PopoverSheet` against the group, focus back on the count. Used by LikeControl and VoteBadge | Anything that is not a reaction |
| `ReactionList`, `ReactionRow` | `src/components/content/reaction-list.tsx` | List: `header`, `status`, `empty`, `hasMore`, `loadingMore`, `onMore`, `onRetry`, `listLabel`, `emptyText`, `errorText`, `scrollKey`, `footer`, rows as children. Row: `user`, `mine`, `date`, `reference`, trailing children | The body of a "who did it" list: skeleton, error with retry, empty text, rows in a 320px scroll area (half the screen on phones) with "Show more"; a row is avatar, @name, "You ·", time. Paging: `useReactionPages(open, sort, load)` (`use-reaction-pages.ts`: lazy, stale after 60 s, no retry on its own, late answers dropped) | Feeds (the feed components) |
| `LikeControl` | `src/components/like/like-control.tsx` | `liked`, `count` (shown compact: 1.2K), `onToggle`, `pending` (the heart ignores clicks, stays focusable, `aria-busy`), `size` md (tinted pill, split by a line) / sm (comments), `likersPanel` + `likersOpen` / `onLikersOpenChange` | The heart: a `ReactionControl` (tone like); the heart "Like" (`aria-pressed`), the count "86 likes. Show who liked" opens who liked. Wired by `useLikeControl(target, count)` (`use-like-control.tsx`) | Never next to or inside the vote badge |
| `LikersPanel` | `src/components/like/likers-panel.tsx` | `likers` (newest first; `withViewerLike` puts the viewer's own on top), `viewer`, `status`, `hasMore`, `loadingMore`, `onMore`, `onRetry`, `reference` | Who liked (built, not yet approved), over `ReactionList`; data from `loadLikers` (our `like` table) | Voters (VotersPanel) |
| `VoteBadge` | `src/components/vote/vote-badge.tsx` | `amount` (formatted by the domain), `count` (current votes, live plus the viewer's change; null: no number), `paidOut` (no arrows; count and final amount, hint on hover), `vote` up/down/null (the voted arrow is a filled circle: payout green up, destructive red down, icon in the matching foreground), `votePercent`, `estimated` (≈ before the amount, explained to screen readers), `onUpvote`, `onDownvote` (an arrow was pressed: open the control; never a vote), `pending`, `size` md/sm; `weightPanel` + `weightOpen` / `onWeightOpenChange` + `weightFocus` (the slider ref): the weight control in a `PopoverSheet` anchored to the badge, focus back on the arrow when it closes; `votersPanel` + `votersOpen` / `onVotersOpenChange` + `votersTitle` + `votersLabel`: the count and amount are one count button that opens who voted; `onIntent` loads the viewer's voting power on hover/focus | The Hive vote: a `ReactionControl` (tone vote), "Hive vote". Wired by `useVoteBadge(target, payout)` (`use-vote-badge.tsx`): every arrow opens the weight control at the remembered weight (a pressed arrow shows the current vote with Remove), only its button votes, first downvote shows the explainer first, logged out opens login; the count comes from the page's vote count store (`vote-count-store.ts`, `/api/votes/counts`); the count button opens the voters list (`useVoters`, loaded only when opened) |
| `VotersPanel` | `src/components/vote/voters-panel.tsx` | `voters` (in order, own vote first: `pinVoter`), `viewer`, `netRshares` (null while unknown), `payoutMilliHbd`, `sort` + `onSortChange` (`value` · `newest`), `status` loading/ready/error, `hasMore`, `loadingMore`, `onMore`, `onRetry`, `reference` (time "now") | Who voted (built, not yet approved), over `ReactionList`: Biggest/Newest tabs, rows with weight (downvote red with its arrow) and share of the payout (`voteShareMilliHbd`, "< $0.001" for a tiny one). Data: `useVoters(target, open)` over the `loadVoters` Server Action | Likers (LikersPanel) |
| `VoteWeightPanel` | `src/components/vote/vote-weight-panel.tsx` | `direction` + `onDirectionChange`, `percent` + `onPercentChange`, `estimate`, `manaPercent`, `loading`, `currentPercent` (the viewer's vote), `onVote`, `onRemove`, `pending`, `sliderRef` | The approved weight control (opens for every vote), shown by VoteBadge | Settings (VoteWeightSettings) |
| `VoteWeightPicker` | `src/components/vote/vote-weight-picker.tsx` | `value`, `onChange`, `label` | Slider 1–100 % plus the 10/25/50/75/100 presets; shared by the panel and Settings | — |
| `VoteWeightSettings` | `src/components/vote/vote-weight-settings.tsx` | `initial` (VotePreferences) | /settings "Voting": the upvote and downvote starting weights of the weight control, Save | — |
| `DownvoteExplainer` | `src/components/vote/downvote-explainer.tsx` | `open`, `action` continue / downvote (the confirm label), `onOpenChange`, `onConfirm` | The first-downvote dialog (remembered per device) | — |
| `MarkdownComposer` | `src/components/content/markdown-composer.tsx` | `value`, `onChange`, `onSubmit`, `onCancel?`, `submitLabel`, `placeholder`, `label`, `error`, `pending`, `autoFocus`, `maxBytes`, `id?` (the text field's, for an outside label), `variant` comment / post (tall field, post-size preview and buttons), `beforeActions?` (rendered above the submit row: the post's tags), `characterLimit?` {max, measure} (snaps: an always-visible "n / 280" counter, over the limit blocks posting), `uploadImage?` (a stand-in for the upload call: tests, /dev/ui) | The one text composer: Write / Preview (rendered by the ONE content renderer through `previewBody`), toolbar (`applyMarkdownFormat`; the image tool uploads), byte counter, Ctrl/Cmd+Enter. Images upload from the toolbar's file picker, by paste or by drop (`useImageUpload`): a placeholder "![Uploading image 1…]()" at the caret at once, replaced by `![](url)`, or removed with the reason under the field; files one after another; posting waits while any uploads; logged out, the login dialog ("Log in to upload images"). A pasted image link works as before. Drafts with `useDraft(key, initial)`. Comments, replies, edits, posts and snaps | — |
| `CommentComposer`, `RootCommentComposer`, `EditCommentComposer` | `src/components/comment/comment-composer.tsx` | `parent` / `post` / `comment`, `onClose` | Reply inline, "Add a comment" on the post page, edit in place; inside `CommentThreadProvider` (optimistic thread changes, `comment-edits.ts`) | — |
| `CommentOwnerMenu` | `src/components/comment/comment-owner-menu.tsx` | `name`, `canDelete`, `onEdit`, `onDelete` | The author's "⋯" menu: Edit, Delete (confirmation; disabled with the chain's reason) | — |
| `CommentHeading` | `src/components/comment/comment-heading.tsx` | `total` | "N comments", following optimistic changes (`useCommentCount`) | — |
| `RelationButton`, `RelationToggleButton` | `src/components/content/relation-button.tsx` | `kind` follow/community, `target`, labels, `variant`, `size`; the toggle alone: `on`, `pending`, `onClick` | Follow / Join toggles with optimistic state (`useFlag`), login gate; hidden for yourself | — |
| `FollowButton`, `JoinButton` | `src/components/user/follow-button.tsx`, `src/components/community/join-button.tsx` | `account` / `community`, `size?`, `variant?` (FollowButton) | Follow an author (UserCard, UserRow, the profile header in primary), join a community (CommunityAboutCard, PostPhoneHeader) | — |
| `TipButton` | `src/components/wallet/tip-button.tsx` | `onTip`, `size` md (icon + label) / sm (label), `iconOnlyOnPhone` (snap row) | Always shown, before and after payout |
| `ContentImage` | `src/components/content/content-image.tsx` | `src` (a proxied URL from the DTO), `alt`, `sizes`, `eager` | A user-content picture in a fixed-height frame (200px phones, 260px from `sm`), cropped, lazy, srcset through the Hive image proxy (`images.loaderFile`) | Avatars (Avatar) |
| `PostCard`, `PostCardSkeleton`, `PostFeed`, `PostFeedSkeleton`, `PostSortTabs`, `FollowingFeedEmpty` | `src/components/post/` | `PostCard`: `post` (PostSummary), `reference`, `eagerImage`, `hideCommunity`, `hideAuthor` (a profile's own feed), `pinned` (badge). `PostFeed`: `sort` (a `FeedTab`), `scope` (PostScope: home, a community, a topic, an author), `initialPage`, `pinned` (shown first, not repeated; Load more through `loadMorePosts` for the same scope, or `loadMoreFollowingPosts` for Following, `loadMoreForYouPosts` for For you, or the optional `loadMore` / `empty` props (the Saved page); cards leave the community out inside one). `PostSortTabs`: `sort` or null, `scope` (the scope's tabs, `feedTabsOf`: Hot / New, plus Following, For you and New users on home; links via `routes.scopedFeed`). `NewUsersWindowTabs` (`new-users-feed.tsx`): `window` (the New users tab's account-age pills, links via `routes.newUsersFeed`); `NewUsersPosts`: `window`, `initialPage` (PostFeed with `loadMoreNewUsersPosts` and its empty state). `FollowingFeedEmpty`: `reason` (`logged-out` / `no-follows` / `no-posts`, from `followingEmptyReason`) | The feed card (desktop: title, 2-line excerpt, image; phones: image OR 3-line excerpt) and the feed | — |
| `ScopedPostFeed` | `src/components/post/scoped-post-feed.tsx` | `scope`, `searchParams` (the page's) | The ONE composition of a feed on a page (server): the scope's tabs from `?sort=`, the feed behind Suspense and an ErrorBoundary, a community's pinned posts first in Hot, and on home the per-user Following and For you tabs with their empty states and notices. Home, community and topic pages use it | Composing tabs and feed by hand |
| `ForYouFeedEmpty`, `ForYouNotice` | `src/components/post/` | `ForYouFeedEmpty`: `reason` (`logged-out` / `no-posts`). `ForYouNotice`: `mode` (`cold` / `off` / `personal`; renders nothing when personal) | The For you tab's empty states (EmptyState) and the quiet one-line card above it while it is not personal | Writing those texts on a page |
| `SavedPosts` | `src/components/bookmark/saved-posts.tsx` | `initialPage` | The Saved page's list: PostFeed with Load more through `loadMoreSavedPosts` and its EmptyState | — |
| `ReadingPrivacySettings` | `src/components/reading/reading-privacy-settings.tsx` | `initial` (personalise on/off), `actions` (optional; the Server Actions by default, fakes in tests and `/dev/ui`) | Settings → Privacy: what is stored, the SwitchField, "Clear my reading history" with a confirmation Dialog | — |
| `ImpressionMarker`, `ReadingTracker` | `src/components/reading/` | `target` (author, permlink) | Invisible. The marker (in PostCard) reports an impression when half the card is on screen for 1 s; the tracker (in PostDetail) reports an open and focused reading time. Both only when logged in, through the one batching queue `readingQueue()` (`reading-client.ts`, over `createReadingQueue` in `reading-queue.ts`) | Sending reading events any other way |
| `PostMeta` | `src/components/post/post-meta.tsx` | `post` (community/topic, author, createdAt, `newAuthorDays?`: the New users feed's "New · n days" badge), `reference`, `editedAt?`, `hideCommunity?`, `hideAuthor?` (a profile's own feed) | The line above a post title, author first: avatar + @author (strong) · in community or #topic (quiet, truncated) · age · edited. One line, never wraps. Cards and the post page; `hideCommunity` on a community's own feed | Comments (CommentList has its own header) |
| `PostActions` | `src/components/post/post-actions.tsx` | `post` (PostSummary fields), `repliesHref?` (default the post; the post page passes `#comments`) | A post's ActionBar wired once through `useContentActions`; share → `useShare` | Snaps, comments |
| `PostComposer`, `PostComposerSkeleton` | `src/components/post/post-composer.tsx` | `mode` create (`account`, `community?` CommunityRef) / edit (`account`, `post` EditablePost) | `/submit`: where (CommunityPicker; fixed when editing), title, body (MarkdownComposer `variant="post"`), tags (TagsField), draft kept per account (`usePostDraft`), checks shown after the first try with focus on the first bad field, Post → `submitPostingAction` → the post's page with the pending view. Browser-only (the skeleton renders on the server) | Comments (CommentComposer) |
| `PendingPostSwitch`, `PendingPostCard` | `src/components/post/pending-post.tsx` | Switch: `state` missing / found, `url?`, `children`. Card: `url`, `pending` (PendingPost), `watch` | After posting: the author's own copy (sessionStorage, 15 min) shown with "Publishing your post..." instead of "not found" or an older text, checked every 3 s through `checkPostPublished`; the page refreshes once Hive has it | Other readers (they see the normal page) |
| `PostOwnerActions` | `src/components/post/post-owner-actions.tsx` | `author`, `permlink` | "Edit post" and the delete menu on the post page, for its author only | Comments (CommentOwnerMenu) |
| `ContentDeleteMenu` | `src/components/content/content-delete.tsx` | `kind` (post, snap), `author`, `permlink`, `editHref?`, `afterDelete` | The author's "⋯" menu with Delete for a root post (post page) or a snap (snap page): a dialog that states the chain's rule, asks the chain first (`checkDeletion`), offers Delete only when allowed, else why and Edit instead; a refusal maps to the same text; afterwards goes to `afterDelete` | Comments (CommentOwnerMenu: the reply's rule is known up front) |
| `CommunityPicker` | `src/components/community/community-picker.tsx` | `value` (CommunityRef or null), `onChange`, `id?`, `disabled?`, `aria-label?`; then either `account` + `joined` ("Post to": null = own blog; `joined` from `useJoinedCommunities()`, undefined while loading) or `all` {label, detail} (a filter: null = all) with `suggestions?` (CommunitySuggestion[]: shown before typing, with their second line) | "Post to": "My blog" first, then a divider and every joined community under "Your communities", A to Z by title (`sortCommunitiesByTitle`), the list scrolling past about nine rows; a loading line while they load; with none joined, a hint and the most subscribed ("Popular communities"). A preselected community (`/submit?community=`) not joined sits right after the blog. Filter: "All communities" first, then the suggestions. Typing searches every community (debounced, `findCommunities`, the directory's read, 8 results, NSFW left out). In the composer it is wrapped by `PostToPicker`, which reads the joined store. `/dev/ui`: 36 joined, loading, none |
| `CreatePostButton` | `src/components/post/create-post-button.tsx` | `community?`, `variant` primary / secondary | "Create post" linking to `/submit` (with `?community=`): the top bar, the community header | The phone tab bar (its own tab) | — |
| `PostDetail`, `PostDetailSkeleton`, `PostPhoneHeader` | `src/components/post/` | `PostDetail`: `post` (PostDetail DTO). `PostPhoneHeader`: `community` or null | The post on its page: meta, h1 title, tags, body (behind `HiddenContent` when hidden), action row, payout note ("Rewards pay out in N days…" while open). `PostPhoneHeader`: phones only, back · community · Join. `COMMENTS_ID` is the comment section's id | Feeds (PostCard) |
| `RenderedBody` | `src/components/content/rendered-body.tsx` | `html` (sanitised, from the DTO's `bodyHtml`), `variant` post (17px long-form) / comment (15px) / snap (16px, images up to 32rem tall) / compact (13px, sidebar: a community's description) | The ONLY way user content HTML reaches the page. Styled by `.hive-content` in `globals.css` (headings, lists, quotes, code, tables in a scrolling `.hc-table` box, `hc-center`/`pull-left`/`pull-right`, images). Turns a video facade (`a[data-embed]`) into its player on click; the player URL is rebuilt from provider + id (`embedPlayerUrl`), never read from the HTML | Text you have as a string (render it as text) |
| `SnapCard` | `src/components/snap/snap-card.tsx` | `snap` (SnapSummary), `reference` (page asOf), `pending?` {status posting/posted, text} | A snap in the timeline: avatar, `SnapMeta` (author, age, "via" badge), body (`RenderedBody` snap), `SnapActions` (ActionBar snap through `useContentActions`). Edge to edge on phones | Posts (PostCard), comments |
| `SnapDetail`, `SnapPhoneHeader` | `src/components/snap/` | `snap` (SnapDetail) | The snap page (`/@author/permlink` when the content is a snap): the snap with hidden-content notice, replies via the post page's CommentSection; phone header with Back to Snaps | — |
| `SnapFilters` | `src/components/snap/snap-filters.tsx` | `filter` (SnapFilter), `community` (CommunityRef or null), `withSnaps` (SnapCommunity[]) | The timeline's app Select (from SNAP_CONTAINER_CONFIG) and CommunityPicker (`all` mode: joined communities, then those with snaps); each change pushes `snapTimelineUrl` | — |
| `SnapTimeline`, `SnapTimelineSkeleton` | `src/components/snap/` | `initialPage` (SnapTimelinePage), `author?`, `filter?` (later pages and empty states under it), `communityTitle?` | The Latest timeline: the viewer's pending snaps first, then pages from `loadMoreSnaps` (LoadMore, cursor). With `author`, one account's snaps (profile tab): no pending snaps, pages from `loadMoreAuthorSnaps` | — |
| `SnapComposeProvider`, `useSnapCompose()`, `SnapComposer`, `NewSnapButton` | `src/components/snap/` | Provider: `target` (SnapComposeTarget, null = posting off, or a promise of one that the server streams; undefined while it loads), `deps?` | Writing a snap: compact card above the timeline (≥ sm), round floating button opening a sheet (phones). Optimistic insert at the top, sent as the `snap` posting action, rolled back with the text kept on failure | Comments (CommentComposer) |
| `SnapsAbout` | `src/components/snap/snaps-about.tsx` | — | Sidebar card "One timeline, every app" | — |
| `HiddenContent` | `src/components/content/hidden-content.tsx` | `visibility` (ContentVisibility from the DTO), `kind` post / comment, `children` | Muted, grey or NSFW content: a dashed notice with the factual reasons (`Content.hidden.reasons.*`) and a "Show" button; not hidden → renders children | Deciding visibility (that is `visibilityOf`, in the mapper) |
| `CommentThreadView`, `CommentList`, `CommentSortTabs`, `CommentThreadSkeleton` | `src/components/comment/` | `CommentThreadView`: `anchor` {author, permlink}, `sort`, `initialPage` (CommentPage), `focus?` {key, postUrl}. `CommentList`: `comments` (CommentNode[]), `reference`, `level`, `focusKey`. `CommentSortTabs`: `sort` or null (`?sort=`; Top has the bare URL) | The thread: Reddit-style nesting with a thread line, a labelled collapse button per comment ("Collapse the comment by @name"), "N more replies" / "Continue this thread" links to the comment's own page, automated accounts folded behind "N automated comments hidden · Show", a focused comment highlighted on its permalink with "View the full discussion" / "Show the parent comment", Load more through `loadMoreComments` | — |
| `LoginPanel` | `src/components/auth/login-panel.tsx` | `onSuccess(session)`, `next?` | The one login UI: account field (remembers the last account on this device), one row per wallet with its state here (ready → "Log in"; not installed → "Get it" link; not available in this browser), progress in place (preparing, approve in wallet, checking; HiveAuth: QR code plus "Open the wallet app" deep link), errors in place; below, "or Continue with Google" when the site offers it. Used by the login dialog, `/login` and `/dev/ui` | — |
| `LinkAccountPanel` | `src/components/auth/login-panel.tsx` | `onSuccess(account)` | The same form with "Link" buttons: the wallet signs a `link` challenge bound to the Google sign-in. Refusals in place; "reauth-required" shows "Confirm with Google" | — |
| `ProviderRow`, `useWalletAvailability()` | `src/components/auth/login-panel.tsx` | `purpose` login/link/connect, `provider`, `availability`, `active`, `disabled`, `onUse` | One wallet row (shared by log in, link and "connect the wallet with the active key" in the authority panel) | — |
| `GoogleSignInButton` | `src/components/auth/google-sign-in-button.tsx` | `next?`, `intent` sign-in ("Continue with Google") / confirm ("Confirm with Google") | The secondary Button as a link to the Google start route, with Google's unaltered "G" (`GoogleLogoIcon`, brand colours `--brand-google-*` in globals.css). Render it only when `viewer.googleOffered` | — |
| `GoogleSteps` | `src/components/auth/google-steps.tsx` | `google` {email, account}, `session`, `onDone?` | The three guided steps after a Google sign-in: 1 signed in (email, its owner only), 2 link your Hive account (LinkAccountPanel), 3 optional: stop the wallet prompts (AppAuthorityPanel). Done steps show a check | — |
| `AppAuthorityPanel` | `src/components/auth/app-authority-panel.tsx` | `account`, `state` granted/missing/unknown, `canGrant`, `reauthRequired`, `onDone?` | The app account's posting authority in plain words (can / cannot / revocable / active key once), its status badge, Grant (Google-linked sessions) and "Remove authority" (whenever granted or unknown, for every session kind, whether or not server signing is on; no Google re-sign-in needed). Both signed in the user's wallet with the active key; asks which wallet when none is connected (HiveAuth on a phone) and says any Hive wallet can remove it. The new state shows at once after the chain confirms | — |
| `AccountSettings`, `AccountSettingsSkeleton` | `src/components/auth/account-settings.tsx` | `settings` (LinkSettings) | `/settings`: sign-in (Google email for its owner, linked account, Unlink behind a dialog that explains the authority stays on chain, then offers Revoke), how actions are signed (`signingState` in plain words) with the authority panel, devices (log out, log out on all devices) | — |
| `LoginDialogProvider`, `useLoginDialog()` | `src/components/auth/login-dialog.tsx` | `open({ action?, onSuccess? })` | The login dialog, mounted once in the root layout. `action` adds "Log in to like posts."; `onSuccess` continues what the user was doing. For a Google sign-in without a link it shows `GoogleSteps` instead | Pages (use `/login`) |
| `LoginPageView` | `src/components/auth/login-page-view.tsx` | — | The `/login` card: LoginPanel, then back to `?next=` (local paths only); a failed Google sign-in's reason (`?google=`); Google without a link: the Google steps; logged in: "You are logged in", Continue, Log out | — |
| `AccountMenu` | `src/components/auth/account-menu.tsx` | — | Top bar corner: "Log in" (opens the dialog), "Finish signing in" after a Google sign-in without a link (opens the Google steps), or the avatar menu (@name, Your profile, Settings, Theme, Log out, Log out on all devices). Skeleton while the session streams in | — |
| `WalletActionsProvider`, `useWalletActions()` | `src/components/wallet/wallet-actions-provider.tsx` | `open(request, seed?)`: `request` a `WalletActionRequest` (transfer, power-up, power-down, power-down-cancel, delegate, delegate-remove, savings-deposit, savings-withdraw, savings-cancel), `seed` the page's balances (otherwise read with `loadMyWallet`) | The ONE money dialog, mounted once in the root layout (wallet cards and Tip open it). Flow `useWalletAction`: balances → `ensureWalletFor` (same account only) → form → review → `broadcastWithActiveKey` → tx id, balances read again after 3.5 s and 10 s | Posting actions (submitPostingAction) |
| `WalletActionDialogView`, `WalletRequired`, `ReviewView`, `ChainError`, `Done` | `src/components/wallet/wallet-action-dialog.tsx` | the view: `request`, `account`, `method`, `wallet`, `state` (WalletFlowState), `isDirect`, `handlers` | The dialog's content per state (the live dialog and `/dev/ui` render the same view). `DialogContent placement="adaptive"`: sheet below 640 px | — |
| `TransferForm`, `PowerUpForm`, `PowerDownForm`, `DelegateForm`, `SavingsForm` | `src/components/wallet/wallet-forms.tsx` | `request`, `wallet`, `account`, `onReview(plan)` | The forms over the domain checks (`checkRecipient`, `checkAmount`, `checkHpAmount`, `checkMemo`); the recipient's existence is asked from the chain (`checkAccountExists`; `RecipientCheckProvider` replaces it in `/dev/ui`) | — |
| `WalletConnectList`, `ensureWalletFor()` | `src/components/wallet/wallet-connection.tsx` | `intro`, `busy`, `onConnect` | The wallets that can be connected (ProviderRow "Connect") plus the HiveAuth hint on phones without Keychain. Shared with the app-authority panel | — |
| `WalletOverview`, `WalletOverviewSkeleton`, `AmountText` | `src/components/wallet/wallet-overview.tsx` | `wallet` (WalletBalances) | The wallet's cards; `AmountText` is the one display of an amount (number, quiet symbol, optional sign) | — |
| `WalletActionButtons`, `WalletRowAction`, `useIsWalletOwner` | `src/components/wallet/wallet-action-buttons.tsx` | `wallet`, `actions` / `request`, `label` | Owner-only buttons opening the dialog; `WalletOwnerPreview` shows them in `/dev/ui` | — |
| `ClaimRewardsButton` | `src/components/wallet/claim-rewards-button.tsx` | `wallet` | The `claimRewards` posting action (server or wallet route), owner only | — |
| `WalletHistory`, `HistoryFilters`, `WalletHistoryError`, `WalletHistorySkeleton` | `src/components/wallet/wallet-history*.tsx` | `account`, `filter`, `initialPage` | The history card (filter links, rows, Load more through `loadMoreWalletHistory`) | — |
| `useWalletDate()` | `src/components/wallet/use-wallet-date.ts` | — | Absolute wallet dates in UTC with the zone ("Dec 25, 2026, 01:23 UTC") | Relative ages (RelativeTime) |
| `WalletApproval`, `WalletApprovalCard` | `src/components/wallet/wallet-approval.tsx` | Card: `provider`, `floating` | The shared "approve in your wallet" state (CLAUDE.md §7). `WalletApproval` is mounted once in the root layout and follows `src/chain`; the card alone is for /dev/ui | Login (LoginPanel shows its own progress) |
| `UserAvatar`, `UserLink`, `UserCard` | `src/components/user/` | `user` (UserRef); `UserLink` also `variant` (`plain` / `byline` / `strong`); `UserCard` also `title` | Every user picture and "@name" link (`byline`: small avatar + strong name, leading a post's meta line; `strong`: the strong name alone, leading a snap's meta line beside its large avatar); `UserCard` is the sidebar box (avatar, @name, Follow) | — |
| `ProfileHeader`, `ProfileHeaderSkeleton`, `ProfileCover` | `src/components/user/` | `profile` (UserProfile) | A profile's header card (server-safe): cover band (`ProfileCover` hides a cover the proxy cannot serve), 88px avatar (`Avatar size="2xl"`), name, @name, reputation badge, about, location / website (nofollow) / joined, follower / following counts linking to the lists, and `ProfileOwnerAction` | — |
| `ProfileOwnerAction`, `EditProfileButton` | `src/components/user/profile-owner-action.tsx` | `account` | The header's button, decided in the browser so the header stays cacheable: Edit profile (to the profile editor) on your own profile, Follow (primary) otherwise | — |
| `ProfileEditForm`, `ProfileEditSkeleton` | `src/components/user/profile-edit-form.tsx`, `profile-edit-skeleton.tsx` | `initial` (EditableProfile), `deps?` (stand-ins for tests and /dev/ui) | The profile editor (`/settings/profile`): display name, about, location, website, profile picture and cover image (`ImageUrlField`); Save re-reads the metadata from the chain, sends `updateProfile` through `submitPostingAction`, asks before replacing metadata that is not JSON, then waits for Hive's database and opens the profile | Settings (other preferences) |
| `ProfileTabs`, `ProfileTabsSkeleton` | `src/components/user/profile-tabs.tsx` | `account` | The profile's tab row over `NavTabs`, from `PROFILE_TABS` and `routes.userTab`; the current tab follows the address | — |
| `profileAccount`, `profileMetadata`, `viewerIs`, `ProfileTabFrame` | `src/components/user/profile-page.tsx` | `params`, the section | What every profile page shares (server): the account from the URL (lower-case redirect, 404 for a non-name), title / description / canonical / Open Graph, "is the viewer this account", and the Suspense + ErrorBoundary frame a tab streams into (a failing tab never takes the page) | — |
| `UserRow`, `UserRows`, `UserList`, `UserListSkeleton` | `src/components/user/` | `user` (User, or a search's PersonResult: User plus `followers`, `recentPosts`) / `users`; `UserList`: `account`, `list` followers / following, `initialPage` | The one row for lists of people, followers lists and search results alike (avatar, display name, @name · reputation, plus followers · recent posts when known, about, Follow); the followers / following list with Load more (`loadMoreUsers`) | Sidebar boxes (UserCard) |
| `AuthorCommentCard`, `AuthorCommentFeed` | `src/components/comment/` | `comment` (AuthorComment), `reference`; feed: `author`, `initialPage` | A profile's Comments tab: "On <post> by @author · age", the body behind `HiddenContent`, the compact action row (Reply opens the thread); Load more through `loadMoreAuthorComments` | Threads (CommentThreadView) |
| `LikedFeed` | `src/components/like/liked-feed.tsx` | `account`, `initialPage` (LikedPage) | A profile's Likes tab: "♥ Liked <age>" above each normal PostCard / SnapCard; Load more through `loadMoreLiked` | — |
| `CommunityHeader`, `CommunityAboutCards`, `CommunityAboutPanel`, `CommunityRow`, `CommunityRows`, `JoinedCommunitiesNav` (+ `View`), `YourCommunitiesCard` (+ `View`), `PageHeaderSkeleton`, `CommunityRowsSkeleton` | `src/components/community/` | `community` (CommunityDetail / CommunityProfile; the About sections also take `extras`, a promise of CommunityExtras or null: Rules and Team stream in under About, left out when null) / `communities` (CommunitySummary[] or CommunityDetail[]); the `*View` variants take a known list, the others read `useJoinedCommunities()` | The community page: header (64px picture, h1 title, name · subscribers · active authors, about, Create post (secondary) and Join), the "About community" sections (About with description, created, language; Rules; Team with role badges and flair) as sidebar cards or one collapsed panel; directory rows with Join (and the account's role badge on a profile's Communities tab, `AccountCommunity`); "Your communities" in the left navigation (first 8, then "See all") and atop the directory; skeletons | — |
| `TopicHeader` | `src/components/topic/topic-header.tsx` | `tag` | A topic page's header: the topic sign, "#tag" as h1, what the page lists. No Join (Hive cannot follow tags) | — |
| `TopicSign` (`size` sm/md/xl), `TopicRow`, `TopicRows` | `src/components/topic/topic-row.tsx` | `topic` (TopicResult) / `topics` | The one "#" sign (header, rows, suggestions); a topic as a list row: sign, #tag link, "n recent posts" | — |
| `SearchCombobox` | `src/components/search/search-combobox.tsx` | `onNavigate?`, `autoFocus?`, `id?` | The search box with suggestions (top bar from md, phone sheet): debounced, cancellable `GET /api/search/suggest`, groups go / search / communities / people / topics, direct jumps; a plain form to `/search` without JavaScript | Filtering a list on the page (SearchBox) |
| `SearchSheetButton` | `src/components/search/search-sheet.tsx` | — | Phones: the top bar's search icon, opening `SearchCombobox` in a `Dialog placement="top"` | — |
| `SearchHeader`, `SearchTabs`, `SearchSortTabs` | `src/components/search/` | `query`, `type` (null: no tab selected yet), `sort` | The search page's h1, its pre-filled SearchBox and the result tabs (links via `routes.search`) | — |
| `PostResults`, `SnapResults`, `CommunityResults`, `PeopleResults`, `TopicResults`, `PostsSection` … `TopicsSection`, `NoSearchResults`, `SearchJump`, `SearchFootnote`, `SearchStart`, `SearchTooShort`, `SearchRateLimited` | `src/components/search/search-results.tsx` | a `SearchPage<T>` and `query` (and `sort`) | One tab's results with Previous / Next; the All tab's titled sections with "See all"; the states. Built from PostCard, SnapCard, CommunityRow, UserRow, TopicRow and EmptyState | — |
| `FeedSidebar` | `src/components/shell/feed-sidebar.tsx` | — | The right sidebar of the general feeds (home, topics): Popular communities and the likes explainer | — |
| `CommunityAvatar`, `CommunityLink`, `PopularCommunities`, `PopularCommunitiesSkeleton`, `CommunityAboutCard` | `src/components/community/` | `community` (CommunityRef / CommunityDetail) / `communities` (CommunitySummary[]) | Community picture, the community link (`variant`: `chip` with picture, strong — phone post header; `quiet`, title only — "in <community>" on a post's meta line), the sidebar boxes (popular list; a post's community: title, about, subscribers, active authors, Join) | — |
| `TopicLink`, `TopicTags` | `src/components/topic/` | `topic` (TopicRef) / `tags` (TopicRef[]) | "#tag" in the quiet style ("in #tag" on the meta line of a post in no community); a post's tag pills (`Badge` links) | — |
| `LikesExplainer` | `src/components/like/likes-explainer.tsx` | — | The "Likes and votes" sidebar card | — |
| `NotificationList`, `NotificationListSkeleton` | `src/components/notification/notification-list.tsx` | `filter`, `initialPage` (NotificationPage), `actions?` (load more, mark read; injected by the `/dev/ui` demo) | The notifications page: auto mark-read on All, "Mark all as read", the unavailable notice, per-tab empty states, Load more |
| `NotificationRow`, `NotificationRowSkeleton` | `src/components/notification/notification-row.tsx` | `item` (NotificationItem), `unread`, `reference` | One row: kind icon, avatars, the sentence from messages, excerpts, age, unread dot; the whole row is a link |
| `NotificationsHeader`, `NotificationFilterTabs` | `src/components/notification/` | `filter`, `onChange?` (else navigates) | Title, Settings link, the filter tabs (shared `Tabs`, size sm) |
| `AlertsButton`, `AlertsButtonView`, `AlertsBadge`, `AlertsCount` | `src/components/notification/alerts-badge.tsx` | `count` for the views | The desktop bell (top bar, from `lg`, logged in) and the phone tab badge, from `useUnreadNotifications()` |
| `NotificationSettings` | `src/components/notification/notification-settings.tsx` | `initial` (settings), `save?` | /settings "Notifications": one `SwitchField` per kind, saved at once, rolled back on failure |
| `ThemeToggle` | `src/components/theme/theme-toggle.tsx` | — | One-tap Night/Light icon button in the top bar | Settings pages (ThemeSwitcher) |
| `ActionBar` | `src/components/content/action-bar.tsx` | `variant`: `card` (feed card and post page: like, comments, tip, save, share) · `snap` (share icon only; on phones tip is icon only and share is left out, so the row is one line) · `comment` (compact like, Reply, Tip, compact vote); `like`, `replies` {count, href?, onReply?}, `vote`, `onTip`, `save` {saved, onToggle}, `onShare` | The one action row for posts, snaps and comments. Vote badge always at the far end; wraps on narrow screens (on phones save/share become icon-only so the row is two lines) |

## App shell — `src/components/shell`

| Piece | File | Notes |
|---|---|---|
| `AppShell` | `app-shell.tsx` | Skip link, `TopBar`, left nav from `lg`, bottom tab bar below `lg`. Mounted once by `src/app/(site)/layout.tsx` (and the 404 page). |
| `PageLayout` | `page-layout.tsx` | Every page's `<main id="main">` (max 760px) and optional right `aside` (from `xl`). |
| `TopBar` | `top-bar.tsx` | Site name, Posts / Snaps, search (GET `/search` via `next/form`), Create post, theme, `AccountMenu`; compact on phones. |
| `MobileTabBar` | `shell-nav.tsx` | Phone tab bar; "Profile" goes to the user's profile when logged in (and stays selected on its tabs and lists, not on the account's posts), else to `/login?next=<this page>`. |
| Navigation entries | `nav-items.ts` | The one list of hrefs, icons and labels for the section switch, left nav and tab bar. |
| `DegradedNotice` | `degraded-notice.tsx` | The ONE notice for data read from a Hive node because HafSQL could not answer and the answer is partial (`degraded` on the DTO). `area`: `comments` · `following` · `userList` · `subscriptions`; text in the `Degraded` messages namespace; renders `StatusNote`. |
| `NotBuiltPage`, `NotBuiltNotice`, `notBuiltMetadata` | `not-built.tsx` | The ONE page for routes that are not built yet (and the 404): shell + EmptyState + "Back to the feed". `NotBuiltNotice` is the notice alone. |
| `MissingPage`, `missingMetadata` | `missing-page.tsx` | The ONE not-found body (`kind`: post, account, community, topic, or null for any URL), over the NotBuilt notice; a missing post is wrapped in `PendingPostSwitch`. Used by every `not-found.tsx`, including the root one that the proxy's 404 rewrite renders (CLAUDE.md §4 "Not found is a real 404"). |

Providers in the root layout (`src/app/layout.tsx`): `SessionProvider` (the viewer promise, never awaited on the
server), `LoginDialogProvider`, `LikeStoreProvider`, then `WalletApproval`.

Hooks:

- `useSession()` (`src/components/auth/session-provider.tsx`): `undefined` while the session streams in, `null`
  logged out (or a Google sign-in without a link), else the Session DTO. `useViewer()` adds the Google sign-in
  (`google` {email, account}) and `googleOffered`. `useSetSession()` for wallet login and logout, `useSetViewer()`
  after linking, unlinking or a grant (with `refreshViewer()`).
- `useRequireLogin()` (`src/components/auth`) returns `requireLogin(action, run?)` for `"like" | "vote" | "tip" |
  "save" | "reply" | "follow" | "join"`: logged out it opens the login dialog ("Log in to vote.") and runs `run`
  after login; logged in it runs `run`, or, for an action that is not built yet, shows the one "Voting is coming
  soon." toast. An action becomes real by passing `run` (and adding it to `BUILT_ACTIONS`).
- `useContentActions(target, likeCount)` (`src/components/content`): the like, vote, tip, save and reply handlers
  for one post, snap or comment. PostActions and the comment thread use it; wire a new action here.
- `useLike(target, count)` (`src/components/like/like-provider.tsx`): the heart's shown state from the one like
  store: optimistic, batched into one transaction (up to 5 likes, 1.2 s window) sent through the one switch
  (wallet, or our server for a server-signing session), rolled back with a toast on failure (Settings link for
  authority problems), and the viewer's real state for every heart on the page in one `/api/likes/state` request.
- `useWalletLogin()`, `useLinkAccount()`, `useLogout()` (`src/components/auth`): the login, link and logout flows
  (one signed-challenge flow underneath). `useAppAuthority(account)`: grant / revoke the app account's authority.
- `useUnreadNotifications()` (`src/components/content/posting-provider.tsx`): `{ count, refresh, clear }`, the
  unread count from the viewer-state batch (`notifications: true`), read once per page when a badge shows.
- `useShare()` (`src/components/content`) opens the share sheet or copies the link.

## Pure helpers — `src/lib`

| Helper | File | Does |
|---|---|---|
| `formatCount(value, locale)` | `format-count.ts` | Exact below 1,000, compact above ("1.2K"); negatives/NaN → 0. Tested. |
| `initials(name)` | `initials.ts` | Up to two initials for avatar fallbacks. Tested. |
| `relativeTime(then, now)` | `relative-time.ts` | `{ unit, value }` for "5m ago" labels; the caller picks the clock. Tested. |
| `applyMarkdownFormat(text, start, end, format)` | `markdown-format.ts` | Bold, italic, link, quote, image around a selection; returns the text and the new selection. Tested. |
| `newToggle`, `startToggle`, `confirmToggle`, `rollBackToggle`, `shownToggle` | `optimistic-toggle.ts` | The optimistic on/off state machine (Follow, Join). Tested. |
| `base58(text)` | `base58.ts` | Bitcoin-alphabet base58 of UTF-8 text (the image proxy's URL encoding). Tested via `src/domain/media`. |

## Tests

Vitest, `*.test.tsx` next to the component, first line `// @vitest-environment jsdom`, rendered with
`renderWithIntl` from `src/test/render.tsx` (real English messages). Covered: LikeControl heart/count targets, pressed, pending,
VoteBadge open/pressed/paid-out, field error wiring, the theme head script, RelativeTime (server render against the
reference, live clock after mount), PostCard essentials, the login panel and account menu, and the like flow
(optimistic, batched, rollback, viewer state) and the same like in both signing modes (`like-signing.test.tsx`). Components that need the app's providers render with
`renderWithApp` (`src/test/app-providers.tsx`; `session` option) and mock `@/chain` with `src/test/chain-mock.ts`. The content renderer (`src/domain/content/content-renderer.test.ts`,
XSS vectors included) and the comment tree (`src/domain/comment/comment.test.ts`) are tested as domain code; the
renderer's torture test is the "Post page" section of `/dev/ui`.
