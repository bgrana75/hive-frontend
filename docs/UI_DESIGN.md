# UI design

> **Status: the design language and the main layouts are approved.** New screens follow them and are polished on
> the running site; this file records what was agreed.

## Decisions so far (owner, 2026-12-19)

- **Posts section follows Reddit's current card layout** as closely as Hive data allows: left navigation,
  centre feed of cards, right sidebar with community information.
- **Three separate actions on every post and comment, kept visually apart:**
  - **Like** — a heart with a count. Free and unlimited. This is the interest signal that drives the feed.
  - **Hive vote** — a badge of its own, away from the heart: up arrow, vote count | payout amount (the like pill's thin line between them, 8px each side; no line when only the amount shows), down arrow. This is the
    stake-weighted (financial) vote. After the 7-day payout the arrows go and the final amount stays.
  - **Tip** — always available, before and after payout. Sends HIVE or HBD to the author.
- **The feed is the product's differentiator**: ranked by interest (likes, reading time and the other signals in
  `docs/RECOMMENDER.md`), never by payout. No "why am I seeing this" explanation on cards for now.
- **Posts that are not in a community get topic pages** built from tags, so they still have a subreddit-like home.
- **Snaps section follows X's layout** (owner approved the first mock-up 2026-12-19): left navigation, composer
  and one timeline in the centre, right sidebar. Snaps from every microblog app share the timeline, each with a
  "via" app (muted text; none for our own container). Same actions as posts (heart, replies, tip, share, separate vote badge).
  - Auto-generated threads (e.g. Sportsbites match threads) are grouped in the sidebar, not in the timeline.
  - Trailing runs of hashtags are stripped from the displayed text.
  - Composer limit of 280 characters is provisional.
- The mock-ups (design canvas, private to the owner) are the reference for layout until this file has the full
  spec. Colours and type in them are placeholders.
- **Mobile layout approved (owner, 2026-12-19)**, per the mobile mock-ups in `docs/mockups/`:
  - Compact top bar with the Posts/Snaps switch and search; sort or tab chips below it.
  - Full-width cards. A card shows the image **or** a three-line excerpt, not both.
  - The left navigation becomes a bottom tab bar: Home, Communities, Create, Alerts, Profile. A user's
    communities and topics live under Communities.
  - Post page: back arrow and community name with Join in the top bar; replies indented with a thin line; the
    comment box pinned at the bottom. Snaps: a round "new snap" button.
  - The phone action row is one line (2026-12-26, as the mock-up intended): what does not fit goes into a More
    menu (see "Identity and density" below).
- **Remaining screens** (post composer, profile, wallet, notifications) are not mocked up: they are
  built in the same design and polished on the running site (owner, 2026-12-19). Record what gets agreed here.

- **Author first on posts, the community at the line's far end** (owner, 2026-12-23, confirmed and placed
  2026-12-26, "like PeakD does"): a post's meta line starts with the author (small avatar + **@name**, bold,
  the strongest thing on it) · age · edited · badges. At the same line's right end, a quiet place: the
  community (small avatar + name, muted, truncating first: the author never truncates) for a post in one, its
  topic ("#tag") for a post in none, nothing when it has neither. On a community's own page the community is
  not repeated (except a cross-post's original, whose community differs). Compact view: the place stays on
  the meta line, left of the thumbnail, so the row is no taller; when that line is narrower than 18rem
  (a compact row on a phone) the place is left out, and below 15rem the byline's avatar too. Video cards
  (`PostWatch`) and Snaps keep their own lines. Screenshots: `docs/mockups/built/identity-post-meta-*.png`.
- **The author's reputation and one baseline** (owner, 2026-12-28): the post byline shows the author's Hive
  reputation right after the name, "@name 72" as other Hive front-ends do: in a small quiet pill (owner, same
  day: "put the reputation in a badge"; the `xs` muted Badge, 11px), not a link, named "Reputation 72" for screen readers; hovering, keyboard-focusing or tapping it opens a small
  panel, "Reputation 72" and the author's KE ratio (owner, 2026-12-28: "when you mouse over reputation, show KE"; "KE
  1.34", lifetime author + curation rewards ÷ own HP, PeakD's and @azircon's definition, with "Rewards earned ÷ Hive
  Power"; read only when opened; on a failed read the reputation line alone), in the reader's number
  format; nothing when we hold no score (never a placeholder). On a line under 18rem (a compact row on a phone)
  the pill steps aside so the name fits; the community at the far end gives way first (ellipsis, then its picture
  alone, then nothing). On post cards (both views), the post page and a
  video post's page (beside the large avatar). Not on snaps (X's quiet one-line meta, where a number
  crowds a 360px row, and the reputation store covers post authors only), comments (the 360px nested rows
  are already at their limit) or video cards (the title leads there, as on video sites). Every word of a meta
  line shares one baseline (`META_LINE`: `items-baseline`), with pictures centred on the text (`align-middle`)
  and pills (badges) centred on the line. Screenshots: `docs/mockups/built/post-meta-reputation-*.png`.

## Identity and density (2026-12-26, branch `feature/visual-identity`; the owner delegated the choice)

The owner asked for the app to feel "a bit more modern/fun" without losing each section's format (Posts =
Reddit, Snaps = X, Videos = YouTube), and delegated the logo and the brand colour ("go for it, I trust you").
What was chosen, and why:

- **Brand colour: the like's pink, made the brand.** The heart is the product's signature (likes drive the
  feed), so the brand grows out of it instead of competing with it: Night `#FF6B95` (label `#110F15`), Light
  `#C81E63` (label white), with a quiet `brand-muted` surface. It appears in few places: the logo, Create post
  and the phone's New snap button, the current left-navigation entry and tab-bar icon, the focus ring and the
  navigation progress bar. Primary buttons stay neutral, links stay text-coloured, content actions never use it,
  payout green stays quiet text. Contrast: `docs/UI_COMPONENTS.md` "Themes".
- **Logo: the talking heart.** One original shape: a heart whose point sweeps to the lower left into a
  speech-bubble tail ("likes and conversation"), plus the wordmark HiveBR (`SITE.name`) in the display face at
  800. No bee, honeycomb or hexagon, and not derived from Hive's or any other logo. It is one path, one colour,
  readable at 16 px, and works in both themes and reversed; the app icons put it in the brand pink on a Night
  tile (the maskable icon keeps it inside the safe zone). Geometry in `src/components/brand/brand-mark.ts`.
  Rejected while sketching: a speech bubble with a heart cut out (busy at 16 px), a heart with three dots
  (reads as "typing", too literal).
- **Type: Bricolage Grotesque for titles and headings only** (600 for titles, 800 for the wordmark), Inter for
  everything else. It has a friendly, slightly quirky grotesque voice without hurting legibility, and full
  Portuguese and Spanish coverage (ã ç ñ ¿ verified). Rejected: Sora (geometric, clean, but colder and wider,
  so long Portuguese titles wrapped sooner). Comparison: `docs/mockups/built/identity-type-options.png`.
- **Surfaces: warm and calm.** Night stays the default and dark: a near-black with a faint plum tint, cards a
  step lighter with a hairline top light; Light is a faint rose-grey page with white cards and a soft shadow.
  Greys are calmer (a touch of the brand hue), hover is clearer, radii a little rounder (cards 15px, fields and
  menus 11px), menus and popovers have a soft shadow. Edge-to-edge phone cards have no shadow.
- **Section accents:** Posts orange, Snaps blue, Videos violet (each with a muted surface). The section switch's
  current pill wears its section's accent with an icon; the section's own tab rows (feed sorts, Snaps' Latest,
  the Videos views) wear it too. The page itself stays neutral.
- **Snaps are X-like rows:** one continuous surface with hairline dividers, the avatar in a left column, one meta
  line (author · age · "via" app), the action row under the text (across the row on phones).
- **Reading density (owner, 2026-12-27, denser again 2026-12-29; X for snaps):** post bodies 15px / 22px with 10px
  between blocks; body headings 18 / 17 / 15px (the last bold) with 20px above them, so a heading belongs to the
  text under it; quotes in a row 4px apart (an author's empty `<p></p>` spacer keeps its gap); lists and table cells on the
  same rhythm (cells 6×10px); code blocks 13px. Page titles 24px from `sm` (22px on phones); comments 14px / 20px
  with 7px between blocks, so they read as secondary; snaps 15px / 20px with 6px between blocks and their headings flattened
  to bold at body size. The gap between blocks is the same inside a wrapper (`<div class="text-justify">`, `<center>`:
  PeakD and others often wrap a whole body), for block children only. Snap rows: 12px padding, a small gap under the meta line (also before a heading), long snaps
  cut at ten lines of TEXT with "Show more" (pictures and videos never count, are never sliced and stay visible under the cut, as on X; never on the snap's own page), a link written as its URL shown shortened like X
  (host and the start of the path, about 32 characters; href unchanged, full URL on hover; snaps only), "via" the
  app as small muted text and left out for our own default container (PeakD Snaps), and a quiet action row: plain
  muted icons with small counts, no pills, 32px (44px touch targets on phones), colour only on hover and once liked
  (like colour) or voted (green / red); the payout keeps its green. Post cards, the compact view and comments keep
  their action rows. Screens: `docs/mockups/built/density-{post,comments,snaps}-{night,light}-{1440,360}.png`.
- **Posts lead with their author**, the community quiet at the line's right end (see the decision above).
- **Compact posts view** ("Card" default / "Compact": meta, title, small thumbnail on the right, the action row),
  a small icon switch at the end of the feed's control row, remembered per device (localStorage plus a head
  script, like the theme: no flash, the public HTML stays cached).
- **Action row: always one line.** Like, comments and the vote are always there (the badge at the far end);
  reblog, tip, save, share and cross-post show as the width allows, the rest in one More menu. On the narrowest
  rows the down arrow also moves into More and the vote count is read out instead of shown.
- **Left navigation:** "Your communities" folds from its heading (remembered per device), lists five with Show
  all, and the column scrolls on its own so Privacy · Terms are never pushed off screen.
- **Wallet, one press away** (owner feedback, 2026-12-28): logged in, a "You" group under Explore holds
  "Wallet" (current on your own wallet page), and the account menu lists it after Your profile. Logged out it is
  in neither, as Saved. Phones (no left navigation, no account menu below `md`, a full tab bar) reach it through
  the Profile tab, whose own row has the Wallet tab; the Profile tab stays current there.

Screenshots (DB-less `/dev/ui` with recorded items, both themes, 1440 / 768 / 390):
`docs/mockups/built/identity-*.png`; before/after of the home cards: `identity-before-home-*` and
`identity-home-card-*`.

## Visual language (owner, 2026-12-19; colours and type replaced 2026-12-26, above)

**"Night" is the default theme; a light theme ships alongside it.** Both use the same type and shapes, so a theme
is only a set of colour tokens (CLAUDE.md §5). The current values and their contrast are in
`docs/UI_COMPONENTS.md` "Themes"; the original values of 2026-12-19 were:

| Token | Night (default) | Light |
|---|---|---|
| Page background | `#0E1116` | `#F3F4F6` |
| Card / surface | `#171B22` | `#FFFFFF` |
| Text | `#E8EAED` | `#14171C` |
| Muted text | `#9AA3B2` | `#555C69` |
| Border | `#2A303B` | `#E2E5EA` |
| Like (heart) | `#FF7A96` on `#2A1620` | `#BE123C` on `#FFF1F3` |
| Payout amount | `#5BD08A` | `#166534` |
| Primary button | text colour as background, page colour as label | same rule |

- **Type:** Inter for text, Bricolage Grotesque for titles (2026-12-26). Card titles 19px semibold; body 13–16px (reading sizes below, "Reading density").
- **Shapes:** cards 15px radius, pills and buttons fully rounded, 1px borders, soft shadows on cards and menus
  (2026-12-26). Controls are 40px high (36px in comment rows); single-line inputs, selects and the search box
  are pills too, text areas and menus use 11px.
- The theme follows the user's choice and is remembered; first visit uses Night.
- Every text/background pair must pass 4.5:1 contrast in both themes.

## Posting actions (2026-12-22)

Screens: `docs/mockups/built/actions-*.jpg` (Night and Light, 1280 and 390 wide).

**Approved (owner, 2026-12-23): the weight control opens for every vote.** Nothing is voted in one click.
- The up arrow opens the vote weight control on the Upvote tab, the down arrow on the Downvote tab (after the
  first-downvote explainer). Only the control's button ("Upvote 50 %", "Downvote 100 %") votes.
- An arrow that is already pressed opens the same control showing the current vote ("You upvoted at 50 %.") with
  "Remove vote" next to the vote button. Removing is never one click either.
- The control: Upvote / Downvote tabs (separate weights), the weight in large type, the estimated value of this
  vote in HBD ("≈ $1.00 to the author", "≈ −$2.30 from the reward"), a 1–100 % slider, presets 10 / 25 / 50 / 75
  / 100 % (full-width row, the chosen one filled), the voting or downvote power left, the buttons, and a hint.
- It starts at the user's remembered weight for that direction: the weight they last voted with, or what they
  set on /settings ("Voting", starting weights, 100 % until changed). The setting only preselects the weight.
- Desktop: a popover under the badge, aligned to its end. Phones (below 640px): a bottom sheet with full-width
  40px buttons, in thumb reach (`PopoverSheet`).
- Keyboard: Enter or Space on an arrow opens it with focus on the slider (arrows 1 %, Page Up/Down 10 %,
  Home/End); Tab reaches the presets and buttons; Enter on the button votes; Escape closes without voting and
  focus returns to the arrow.
- The viewer's own vote: the voted arrow is a filled circle, green for an upvote and red for a downvote (fixed
  2026-12-23 after the owner did not see an earlier vote: a coloured icon alone was too weak next to the
  green amount, especially in Light).
- The amount has no chevron (the arrows are the way in to voting). While a vote is pending the amount shows "≈"
  with the estimate added. With the vote count it opens the voters list (below, built, not yet approved).

**Built, not yet approved** (raise with the owner):
- Action + count (owner request 2026-12-23; `actions-reactions-*.jpg`, `actions-likers-*.jpg`, `actions-voters-*.jpg`):
  the heart and the vote badge are each ONE control with two separate hit targets: the icon acts, the number
  opens who did it. The groups keep their looks so votes and likes stay apart: the like stays a tinted pill
  (filled in the like colour once liked) split by a thin line into [heart | count]; the vote stays its card pill
  [up arrow | count and payout | down arrow], the voted arrow still a filled circle. Comments keep the quiet
  versions (no surface). Each target has its own hover tint, focus ring and name: "Like" (pressed when liked),
  "86 likes. Show who liked"; "Upvote with your Hive stake", "Pending payout $2.01, 128 votes. Show who voted".
  The count and the payout are one button (one tab stop, no third arrow), the count in muted type before the
  green amount; no number while the count is unknown, "0" when there are none. After payout the arrows go and
  [count payout] stays. No hover popups (phones have no hover).
- Who voted: the vote's count button opens the list in a `PopoverSheet` (a popover against the badge on desktop,
  a bottom sheet on phones). Its title is the count and the amount ("128 votes · $2.01 pending", "… paid" after
  payout). Inside: Biggest / Newest tabs, then rows of avatar, @name (link to the profile), the weight ("50 %"; a
  downvote in red with its arrow, "−50 %"), the vote's share of the payout ("$0.42", "−$0.75", "< $0.001" for a
  tiny vote) and when it was cast. The viewer's own vote is pinned first and marked "You ·". 20 rows per page in
  a scroll area with a fixed height (320px; half the screen on phones), "Show more" for the next 20. A note says
  the shares are estimates from rshares. Loaded only when opened, never with the feed.
- Who liked: the like's count button opens the same kind of list, titled "113 likes": newest first, avatar,
  @name and when, 20 per page with "Show more", the viewer's own like on top ("You ·") as soon as they tap the
  heart, and a note: "Likes are free and public. They are not Hive votes and pay nothing."
- The counts: the like count is the one the card already carries (our likes index), the vote count is read live
  for the items on screen after first paint (one request per page) and moves at once with the viewer's own vote
  (+1, −1 on removal, back on a refusal), as the like count does.
- Downvote explainer: the first downvote on a device opens a short dialog (what it does, that it costs downvote
  mana) before the weight control; "Continue" or "Cancel" ("Downvote" when the downvote was chosen on the
  control's tab). Remembered per device.
- Image upload in the composer (2026-12-24): the toolbar's image button opens the file picker (it no longer
  inserts an image-by-URL template; pasting a link still works); paste or drop images on the field. Each image
  shows as "![Uploading image 1…]()" in the text at once, the line under the field says "Uploading an image…"
  and the submit button waits; on success the placeholder becomes the image's markdown, on failure it goes
  away and the reason shows under the field in red. A dragged file outlines the field.
- Composer tools (2026-12-24, **built, not yet approved**; screenshots `docs/mockups/built/composer-tools-*`):
  the formatting bar moved to its own row under the Write / Preview tabs, ghost icon buttons in groups with thin
  separators, one Tab stop (arrow keys move between tools), each with a tooltip naming it and its shortcut
  ("Bold (Ctrl+B)", "⌘B" on Apple). Posts get the full set (heading menu: Heading / Subheading; bold, italic,
  strikethrough | link, image, quote, bulleted, numbered | inline code, code block, table, divider, centre);
  comments, replies and snaps a compact set (bold, italic, link, quote | bulleted list, inline code, upload an
  image). On a phone the bar scrolls sideways (all tools one swipe away, nothing hidden in a "more" menu; the
  cut-off last tool shows there is more). Link and image are dialogs (image: "Upload from your device", or an
  address with a description and a position: in the text, centred, left or right with text beside it; a bottom
  sheet on phones). Lists continue on Enter, Tab indents list items, a link pasted over selected text links it.
  Posts show "312 words · 2 min read" right of the tabs, and from 1280px a third tab "Side by side": text and
  preview in two columns, the main column widening into the empty sidebar space, the preview following the text
  a moment after typing.
- Comment composer: Write / Preview tabs, a ghost-button toolbar (the compact tool set above), a byte
  counter from 80 % of the limit, Ctrl/Cmd+Enter to post, the draft kept per target on the device for 7 days.
  The post page has an "Add a comment" button that opens it above the thread; Reply opens it inline under the
  comment, indented like a reply; Edit replaces the comment's body in place.
- The author's "⋯" menu on their own comments: Edit; Delete behind a confirmation, disabled with the reason
  when the chain would refuse (replies, votes, paid out).
- A new comment appears at once in the thread with "Posting…", then "Posted" (or "Edited", "Deleted"); a failure
  removes it and keeps the text in the composer.
- Follow / Join toggle: secondary "Follow" / "Join"; once on, a quiet "Following" / "Joined" (pressed state).
  Never shown on your own profile.
- Post composer (`/submit`, 2026-12-22): one card, "Create a post" / "Edit your post"; "Community" as a searchable
  pill (community picture, "No community" first, then communities by members, a check on the chosen one), and
  under it the checkbox "Also show on my blog" (owner request 2026-12-25, as PeakD offers it: checked by default
  with a community; on and disabled with none, with the hint that such a post is always on the blog; not shown
  when editing); title;
  the comment composer's Write / Preview body at post size (a 320px field, the post page's body size in its preview); tags as
  chips under the body (Enter, comma or space adds; a refused tag stays in the entry with the reason); Cancel and
  Post bottom right. Checks show only after the first Post press, each under its field, plus "Check the
  highlighted fields." and focus on the first one. The place of a post being edited is shown as text ("A post
  stays where it was posted."). Full width of the main column, edge to edge on phones.
- After posting: the post's page shows the author's own copy with a "Pending" badge and "Publishing your post…"
  until Hive has it (then the real page), never "not found"; after a minute "Check again".
- "Edit post": a ghost button with a pencil at the end of the post's meta line, for its author only.

## Communities and topics (built 2026-12-23)

Screens: `docs/mockups/built/community-*.jpg`, `communities-*.jpg`, `topic-photography-*.jpg` (Night, 1280 and 390).

**Built, not yet approved** (raise with the owner):
- Community page `/c/hive-NNN`: a header card (64px picture, title as h1, name · subscribers · active authors,
  the about line, Join; Join on the right from `sm`, under the text on phones), then Hot / New and the same feed
  and cards as home. Cards inside a community leave the community out of their meta line. No banner: Hive
  communities rarely have one.
- Pinned posts: in Hot only, all of a community's pins (up to 5) as full cards at the top with a "Pinned"
  badge, as PeakD does. Reddit shows them as a compact "Community highlights" row instead; with four pins
  (LeoFinance) the feed starts below the fold, so the owner may prefer the compact form or a lower limit.
- "About community", Reddit-style: from `xl` (where the sidebar shows) three sidebar cards — About (the
  community's description rendered small, created date, language, name), Rules (numbered, from hivemind's
  `flag_text`, one per line), Team (owner, admins, moderators with role badges and flair). Below `xl` the same
  sections fold into one collapsed "About community" panel under the header.
- Communities directory `/communities`: a name filter (search box, `?q=`), "Your communities" first for a
  logged-in viewer (no filter, page 1), then all communities most active first (active authors, then
  subscribers; NSFW ones left out), 25 a page with Previous / Next, Join on every row.
- Left navigation: a "Your communities" group under Explore for a logged-in viewer who joined some (first 8,
  then "See all N" to the directory). Phones keep the Communities tab, whose page lists them first.
- Topic page `/t/<tag>`: a header with the topic sign and "#tag", then Hot / New over every public post
  carrying the tag (in a community or not), same caps as home, and the home sidebar.
- Unknown community or a URL that is not a tag: the shared not-found page ("Community not found", "Topic not
  found"), as for posts.

## Following feed (2026-12-22)

Screens: `docs/mockups/built/following-*.jpg` (Night; 1280 and 390; the populated state and the empty states from
`/dev/ui`, the logged-out state from the real home page).

**Built, not yet approved** (raise with the owner):
- A third home tab, **Following**, after Hot and New (`/?sort=following`, the same pill tabs). It is shown logged out
  too. The left navigation's "Following" entry (`/following`) redirects to it, and is the highlighted entry
  on that tab ("Popular" on Hot and New).
- Posts by the accounts you follow, newest first, in the normal PostCard, with Load more.
- Logged out: an EmptyState "Posts from people you follow" with a primary "Log in" button that returns to the tab.
- Follows nobody: "You don't follow anyone yet", a secondary "Browse Hot". Nobody followed posted within the
  mirror's 30 days: "No recent posts from people you follow", "Browse Hot".
- Hive data unavailable: the feed's error state ("Your Following feed could not load") with "Try again".
- Reblogs (2026-12-27, below "Reblogs"): posts reblogged by people you follow are in the feed at the time they
  were reblogged, once each, with a "Reblogged by @name" line.

## Reblogs (built 2026-12-27, branch `feature/reblogs`)

Screens: `docs/mockups/built/reblogs-*.jpg` (Night and Light, 1280 and 390; from `/dev/ui`).

**Built, not yet approved** (raise with the owner):
- **Reblog control** on posts (cards and the post page), in the action row after the comment count: the reblog
  icon (↻) and its count in the one action + count control, in the action row's quiet colour (no tinted pill:
  the like keeps its colour as the feed's signal, the vote its green). The icon reblogs or undoes ("Reblog",
  pressed once reblogged, the text colour and a heavier stroke); the count ("14 reblogs. Show who reblogged")
  opens who reblogged, in the same list as the likers (newest first, avatar, @name, when, 20 per page, "Show
  more", the note "A reblog shares the post with the reblogger's followers. It pays nothing."). A post read from
  the chain (outside our index) shows the icon alone, without a count.
- Not on your own posts (it does nothing for your followers). The one use of reblogging your own post, putting a
  community post on your blog, is the composer's "Also show on my blog". Not on snaps or comments: Hive front-ends reblog posts only (3 of 1,270 reblogs in a day were of
  replies), and a snap's audience is the timeline, not followers.
- The first reblog on a device opens a short dialog first: "Reblog this post?", that it shares the post with
  everyone who follows you, that it shows in their feeds and on your blog on every Hive app, that it is public
  and stays on the chain, and that it can be undone; "Cancel" and "Reblog". Remembered per device, like the
  downvote explainer. Undoing needs no dialog.
- Optimistic: the icon and the count move at once, roll back with the shared error toast on a refusal.
  Logged out, a tap opens login and reblogs after it.
- **"Reblogged by"**: in the Following feed and a profile's Blog view, a quiet line above the card's meta line,
  "↻ Reblogged by @name" ("and 2 others" when several people you follow did). None when you follow the author.
- **Profile → Posts**: a pill filter under the tab bar, "Posts" / "Posts and reblogs" (`?view=blog`, Hive's
  `/@name/blog` maps to it). Blog is hivemind's blog: posts outside communities, community posts the author put
  on their blog (their own reblog), and others' posts they reblogged; Posts lists every post. Blog lists the last 30 days (the mirror); empty: "Nothing in the last 30 days",
  "Older posts are under Posts."

## Settings → Content: automated comments and snaps (built 2026-12-23, branch `feature/automated-filter-setting`)

Screens: the `/dev/ui` "For you, Saved and privacy" section (`Settings → Content`, both states).

**Built, not yet approved** (raise with the owner):
- A "Content" card on /settings between Notifications and Privacy: one switch, "Hide automated comments and
  snaps" (on by default), with a hint that says what counts as automated, what on and off do, and that rankings
  ignore bots either way. Saved at once with a toast; rolled back if the save fails.
- Threads: unchanged when on (the existing "N automated comments hidden · Show" row). Off: the automated comments
  show after the people's, still slightly faded, with the same row reading "N automated comments · Hide".
- Snaps timeline: off, the bots' snaps appear in place (the page swaps to that timeline once the setting is read,
  a moment after load). On, unchanged.
- One switch, not one per surface: threads are where the filter matters (a quarter of replies), the timeline
  hides about one snap in a hundred, so a second switch would add a choice nobody needs.

## New users feed (built 2026-12-23, branch `feature/new-users-feed`)

Screens: `docs/mockups/built/new-users-demo-night-1280.jpg` and `-390.jpg` (the `/dev/ui` demo: the live tab needs
the `account_age` table, which exists only after the migration and the first ingest pass).

**Built, not yet approved** (raise with the owner):
- A fifth home tab "New users" after For you; on phones the five pills wrap to a second line (as the existing
  tabs bar does), the shared `TabsList` unchanged.
- Under it, a second row of the same pills: Month (default), 3 months, 6 months, labelled "Accounts created in
  the last"; the choice is in the URL (`?joined=`).
- Left navigation: "New users" with a sprout icon, after Following.
- Each card ends its meta line with a quiet badge "New · 12 days" ("New today" on day 0; the exact age as a
  tooltip). Only in this feed.
- Empty state "No posts from new accounts yet … Try a longer period."; error state like the other tabs; the
  shared feed skeleton while loading.

## For you, Saved and privacy (built 2026-12-24, branch `feature/for-you-feed`)

Screens: `docs/mockups/built/for-you-*.jpg`, `saved-page-*.jpg`, `settings-privacy-*.jpg` (Night; 1280 and 390;
the logged-out tab from the real home page, the rest from `/dev/ui` because they need a session).

**Built, not yet approved** (raise with the owner):
- A fourth home tab, **For you**, after Following (`/?sort=for-you`, the same pill tabs), shown logged out too. The
  left navigation's "For you" entry links to it and is highlighted there; `/for-you` redirects to it. Open: should it
  come before Following, and should it be the default tab for logged-in users?
- Logged out: EmptyState "Posts picked for you" with a primary "Log in" that returns to the tab.
- No signals yet: a quiet one-line card above the feed ("This is Hot for now. Like and save posts you enjoy, and this
  feed will follow your interests."). Personalisation off: a one-line card with "Change it in Settings". Nothing left
  to show: "Nothing new for you right now", "Browse Hot". Error: "For you could not load", "Try again".
- Exploration posts look like every other card (no badge).
- **Save** in the action row now works (it was coming soon): optimistic, rolls back on failure, logged out it opens
  login ("Log in to save posts.").
- **Saved page** (`/saved`, "Saved" in the account menu, login required): heading, "Only you can see this list.",
  the normal PostCards newest saved first, Load more, an EmptyState when empty.
- **Settings → Privacy**: a card after the voting card with what is stored in plain words, a "Personalise my feed"
  switch (saved at once), and "Clear my reading history" behind a confirmation dialog.

## Videos on post cards (built 2026-12-23)

Screens: `docs/mockups/built/card-video-1280.png` (the `/dev/ui` demo: 3Speak, YouTube, Skatehive) and
`card-video-390.png` (a real 3Speak card on a phone).

**Built, not yet approved** (raise with the owner):
- A post whose body leads with a video we play (3Speak, YouTube, Skatehive, PeakD, Liketu) shows it where the
  card's image goes: the same facade as in a post's body (the still, the round play mark, the source's name at the
  bottom left) in a 16:9 box. The still is shown whole and never enlarged: a small or upright still sits centred on
  the muted panel instead of being cropped and blown up. A Skatehive file has no still: the panel and the mark only.
- Pressing it plays the video in the card, in the same box (nothing below moves; a tall video is letterboxed).
  3Speak and YouTube start on that one press; one video plays at a time on the page, and one scrolled away pauses.
  The title still opens the post; a modified click (new tab) opens the video's own page.
- On phones the card shows the video (as it shows an image), not the excerpt.
- Excerpts (cards, page descriptions, link previews) leave out the lines that only link to the video
  ("▶ Watch on 3speak.tv", "▶ Watch Video", "Watch clip").

## Videos section (built 2026-12-24, branch `feature/videos-section`)

Screens: `docs/mockups/built/videos-grid-*.png` (the Videos view), `videos-watch-*.png` (a watch page) and `videos-shorts-<w>x<h>.png`
for 1280x800, 1366x700, 1440x900, 1920x1080, 390x844 and 360x740 (the Shorts view, real 3Speak frames, from
`/dev/ui/shorts`, which shows the view with six recorded shorts and needs no database).

**Built, not yet approved** (raise with the owner):
- A third section beside Posts and Snaps: "Videos" in the top bar's section switch, the left navigation's Explore
  group and the phone tab bar (second, after Home). Two views as link tabs at the top: **Videos** (`/videos`) and
  **Shorts** (`/videos/shorts`). Order Videos then Shorts: an open question for the owner.
- **What gives on phones:** the tab bar has six entries; at 360 px every label fits in the three languages ("Comunidades"
  takes 73 px, the others 57 px; no truncation). The top bar's section switch does not fit a third pill beside the
  search and theme buttons, so on phones (below `sm`) it shows Posts and Snaps only; Videos is the tab bar's.
  (Spanish "Publicaciones" already overflowed the top bar by about 19 px at 360 px before this change.)
- **The current section follows the page (2026-12-26):** a video post's watch page, `/videos` and `/videos/shorts`
  mark Videos in the section switch, the left navigation and the phone tab bar; a snap's permalink marks Snaps.
  A page names its section (`PageLayout section`, or `NavSection` where only its data says it), never by URL alone.
- **The top bar never overflows (2026-12-26):** it yields structurally as the window narrows. From `lg` (1024 px,
  the common laptop window) Create post keeps its label, the app's primary call to action; the search field is what
  yields, shrinking to 10rem with its placeholder truncating (gaps a step tighter below `xl`). Below `lg`: the search
  field becomes the search button, the wordmark leaves the mark, Create shows its plus alone; both icon buttons get
  a tooltip. Below `md` the account and Create go to the tab bar, and the phone pills take a tighter padding.
  Measured in en, pt-BR and es, logged out (`/snaps`) and logged in (`/dev/ui/shell`), 360–1440: no overflow; the
  narrowest search field is Spanish logged in at 1024 (160 px). (Below 360, at 320, Spanish still overflows by 15 px.)
- **Controls (revised 2026-12-25, owner: "taking too much space"):** one row above the feed on desktop: the view
  switch Videos | Shorts first (primary, normal pills), a thin divider, Hot | New (small pills), and All videos |
  3Speak (small pills) at the row's end. On a 360 px phone it wraps to two rows (view switch and sorts, then the
  source) in English, Portuguese and Spanish. Shorts keeps the switch at the same spot. Screens:
  `videos-controls-1280-en.png`, `videos-controls-360-{en,pt-BR,es}.png`.
- **Videos view (revised 2026-12-25, owner: "should look more like YouTube"):** the posts feed's videos scope (every
  public post that leads with a video we play: 3Speak, YouTube, files on the allow-listed hosts; Hot and New; "All
  videos" / "3Speak" filter) as a **grid of video cards** across the wide column (no right rail; the "Videos" info card
  is gone). Columns by the column's own width: 1 on phones (thumbnails edge to edge), 2 from 36rem (768 px screens:
  352 px cards), 3 from 60rem (1280: 316 px, 1440 and 1920: 329 px; the shell's 1320 px cap keeps it at three).
  The card (`VideoCard`): a 16:9 still with rounded corners and the source's name in a corner; under it the avatar,
  the title (two lines at most), the author and the community or topic, the age, likes and comments. No excerpt,
  no action row, no payout (Videos are never ranked or shown by payout), no duration (not stored, see below), no
  overflow menu (actions are on the watch page). An upright still (a short, a phone video) sits whole in the middle
  over a blurred, enlarged copy of itself, never cropped to a strip. Nothing plays in the grid and nothing loads
  from a video's site there (no hover previews): the card opens the watch page. Skeleton: the same grid of six
  cards. Screens: `videos-grid-<w>-en.png` (360, 390, 768, 1280, 1440, 1920), `videos-grid-360-{pt-BR,es}.png`,
  from `/dev/ui/videos` (nine recorded real posts, no database).
- **Watch page (built 2026-12-25, not yet approved; changes the post page for video posts only):** a post that
  leads with a video we play (`postLayoutOf`; a post hidden behind a notice keeps the article) is laid out as a
  watch page: Back, the video first and large (16:9, the same click-to-load facade and player as a card's), the
  title, one row with the author (avatar, name, Follow) and Edit for its author, the action row (like, comments,
  reblog, cross-post, tip, save, share, vote), then the description box (community or topic, age, tags, the body
  without its lead player, cut to about six lines with "Show more"), then the comments. "More videos" (the same
  author's first, then the same community's, then Hot videos; our mirror only, at most 12) is the right column
  from `xl` (320 px, compact cards: thumbnail beside title, author, age and counts) and sits between the
  description and the comments below `xl`. Measured player: 360 → 360x203, 390 → 390x219, 768 → 720x405,
  1280 → 636x358, 1440 and 1920 → 676x380. Screens: `videos-watch-<w>-en.png`, `videos-watch-360-{pt-BR,es}.png`,
  from `/dev/ui/watch`.
- **Duration** is not shown: we do not store it. 3Speak's legacy metadata (`json_metadata.video.info.duration`) has
  it for older posts, new 3Speak uploads and YouTube links do not; showing it needs a `content.video_duration`
  column filled by the mapper (and a backfill), YouTube left without one.
- **A Shorts shelf** on `/videos` (a row of upright short thumbnails) was not built: its data would be the Shorts
  view's cached public page, which costs 3Speak reads whenever that cache is cold (every 3 minutes at most), so
  `/videos` would start calling 3Speak; and opening the Shorts view at a given short needs a `?start=` that moves
  that short first (a small change to `ShortsView`). Owner's call.
- **Shorts view:** one short per screen, a vertical scroll that snaps to each, like Reels. Desktop (revised
  2026-12-25): the page has no right rail, so the column is 1104px; the 9:16 stage and a 24rem details column
  are centred in it as one group. The stage is sized from the screen's height (whole frame between the view
  switch and the bottom, 12px clear) and only shrinks for width when the column is narrow; the details column
  is as tall as the stage: previous / next buttons at its top, author, age, caption and the action row at its
  bottom. Measured: 1280x800 stage 347x616, 1366x700 290x516, 1440x900 403x716, 1920x1080 504x896
  (`videos-shorts-<w>x<h>.png`). Phone: the stage on a full-width muted band (always 9:16: 3Speak's player crops any other shape
  off-centre), the details under it, the tab bar stays. The view tabs stay at the top (sticky). The short on screen
  plays muted at once; a round sound button on the stage turns the sound on for the whole feed. Keys: ↑/↓, Page Up/Down or J/K
  move one short, M for sound; a wheel notch or a trackpad swipe moves one short. The caption and the age open the short's page (its comments). Like, comments, tip, share and vote
  for every short; reblog for a short that is a root post (most shorts are snaps).
- States: skeleton (one slide), "3Speak is not responding" (no earlier list), a degraded note (an earlier list),
  "No shorts right now", "You're all caught up" (logged in, every recent short watched), "That's all the recent
  shorts" at the end.

## Snaps (built 2026-12-23)

Screens: `docs/mockups/built/snaps-*.jpg` (Night, 1280 and 390).

**Built, not yet approved** (raise with the owner):
- Snaps timeline (`/snaps`): one column, newest first, only the "Latest" tab
  (For you and Following not built). Each snap: avatar, @author, age, a "via Snaps/Waves/Threads/Sportsbites"
  badge at the end of the line, the body (trailing hashtag runs hidden), the snap action row (on phones tip is an
  icon and share is left out, so the row is one line). Long snaps are not clamped. Accounts marked automated and
  Sportsbites match threads are left out; app-generated snaps (games) are shown.
- Snap composer: a compact card above the timeline (avatar, Write / Preview, "n / 280" counter always visible); on phones a round floating button opens it in a sheet. A new snap
  appears at once at the top with "Posting…", then "Posted".
  Community choice (2026-12-23; moved 2026-12-27, built, not yet approved): logged in, a small chip (people icon or
  the community's picture, its name, chevron) in the submit row, between the "n / 280" counter and the Snap button,
  only as wide as its name (long names truncate, full name as tooltip); there is no row under the box. It opens the
  same list with its search inside ("No community" first, then the joined communities, typing searches all); once
  a community is chosen the list notes "Posts to Snaps, so it shows there too.". Default "No community"; on /snaps
  filtered to a community, that community; otherwise the author's last choice on this device. The new snap shows at
  once in the timelines it belongs to (all, its community's).
- Snap page: `/@author/permlink` shows a snap (not a post) when the content is a snap, with the replies below in
  the post page's comment section; the sidebar shows the author and "One timeline, every app". The Posts / Snaps
  switch and the left navigation show Snaps there.
- Timeline filters (2026-12-23): beside the "Latest" pill, an app select (All apps, Snaps, Waves, Threads,
  Sportsbites) and the community picker (All communities, then the viewer's joined communities, then the
  communities with snaps lately with their counts; typing searches every community). Both are in the URL
  (`/snaps?app=waves&community=hive-NNN`), so they are shareable and Back undoes them. On phones they share one row
  under the pill. A filtered timeline that is empty says why ("No snaps in Draw A Day lately": only apps that tag
  a community count, we keep 30 days). The viewer's own new snap shows at the top only where it belongs (All, or
  the Snaps app without a community).
- Inline video files (2026-12-23, **built, not yet approved**; screenshots `docs/mockups/built/inline-video-*`):
  Skatehive snaps (`<iframe>` on ipfs.skatehive.app), PeakD's `<video>` (ipfs.hivetasks.com) and Liketu clip links
  (media.liketu.social) show the same click-to-load box as YouTube and 3Speak: a 16:9 muted panel, the round play
  mark and the source's name ("Skatehive") at the bottom left; no still yet. Press play and the browser's own
  player takes its place and starts (controls, inline on phones), then takes the video's shape, capped at 70% of
  the screen's height, so a tall phone video is letterboxed and a card never grows past one screen. One video
  plays at a time; one scrolled mostly out of view pauses. Nothing loads from the video's host before the press
  (videos cannot go through the image proxy, so the host sees the viewer's address only then). A file that will
  not play is tried as a picture through the image proxy, then becomes "This video could not be played here.
  Open it on Skatehive". Snaps timeline, snap page, post page and comments; post cards keep their still image.

## Search (built 2026-12-23)

Screens: `docs/mockups/built/search-*.jpg` (Night at 1280 and 390, Light for the All tab).

**Built, not yet approved** (raise with the owner):
- **Header box:** the top-bar box gives suggestions while you type, after a 200 ms pause:
  - Groups: "Go to …" (direct jumps), "Search for “…”", then up to 3 communities, 4 people and 3 topics.
  - Arrows and Enter work; Enter with nothing highlighted searches.
  - `@name`, `#tag`, `hive-NNN` and a Hive post link from any front-end jump straight to our page.
- **Phone search sheet:** on phones the search icon opens a sheet from the top with the same box, focused.
  Choosing an item closes it.
- **The page `/search?q=`:**
  - The heading is "Results for “…”", with the page's own search box, pre-filled.
  - The tabs are All, Posts, Snaps, Communities, People and Topics. Relevant / Newest appears on Posts and Snaps.
  - Pages use Previous / Next. Shareable URLs; noindex.
  - The All tab shows titled sections with "See all".
  - People rows are the followers lists' one user row: avatar, display name, then @name · reputation ·
    followers · recent posts, the about line, and Follow. Topic rows: the # sign, #tag, and "n recent posts".
  - `/search?q=@name` shows a "Go to @name" row first rather than redirecting (decided 2026-12-24, reversible).
  - A footnote says posts and snaps come from the last 30 days and gives the query syntax.
- **States:** start, too short, nothing matches (per tab), could not load (per section on All), and too many
  searches.
- On phones the six tabs are one row that scrolls sideways (`TabsList overflow="scroll"`), with the selected tab
  kept in view (decided 2026-12-24).

## Notifications (built 2026-12-22)

Screens: `docs/mockups/built/notifications-*.png` (Night 1280 and 390, Light 1280 and 390; the list and states
from `/dev/ui`, the logged-out redirect from the real page).

**Built, not yet approved** (raise with the owner):
- `/notifications` ("Alerts"): title, a ghost "Settings" link, filter tabs in the small pill size (All, Replies,
  Mentions, Likes, Follows, Votes, Wallet; `?filter=`), then one card of rows (edge to edge on phones), newest
  first, Load more. Logged out: the login page, back here afterwards.
- A row, X-style: the kind's icon in a left column (heart in the like colour, up arrow in the payout colour,
  the others muted), up to three overlapping avatars, one sentence with the names in bold ("@a, @b and 5 others
  liked your post"), the reply / mention / memo text (two lines), the user's own post as a quiet quoted line,
  the age; unread rows have a dot on the right and a faint tint. The whole row is one link (to the reply in
  its thread, the post, the follower's profile, or for transfers and delegations your own wallet's Transfers /
  Delegations history).
- Likes, votes and reblogs group per post; replies, mentions, follows and wallet events never group. Votes
  show their total ("· $0.45 reward") in the payout colour and only from $0.02; they are off in All and the
  badge until switched on in Settings; the Votes tab explains why.
- Encrypted memos show "Encrypted memo", never the text. Transfers under 0.01 are left out (memo spam).
- Reading is the user's choice, "Mark notifications as read when I open them" (Settings → Notifications, first
  switch, on by default). On: opening All marks everything shown as read and clears the badge (the dots stay
  until the page is left), and "Mark all as read" (ghost, top right of the list) shows only on the filter tabs,
  where it still does something. Off: opening changes nothing; rows stay unread and the badge keeps its count
  until "Mark all as read", which then shows on every tab. No per-row "mark read": the read state is one time
  marker per user, so one row cannot be read on its own (owner request 2026-12-28; no toggle on the page itself).
- Unread badge: a small pill in the primary colours ("99+" past 99) on the phone tab bar's Alerts icon, and on
  a new bell button in the desktop top bar (from `lg`, logged in only), before the theme toggle. The bell is
  a new top-bar element: Reddit has one in the same place.
- Hive data unavailable: a one-line notice above the list, likes still shown. Error, empty (per tab) and loading
  states from the shared components.
- Settings: a "Notifications" card on /settings with one switch per kind, applied at once.

## Profile (built 2026-12-23)

Screens: `docs/mockups/built/profile-*.png` (Night at 1280 and 390, Posts also Light): a busy profile (acidyo),
a new account (elitecrw), the following list, likes (mengao), an unknown account.

**Built, not yet approved** (raise with the owner):
- `/@account` and its tabs share one layout: the profile card (the header, with the tabs as its bottom row), then
  the tab. No right sidebar.
- **Tabs and controls (revised 2026-12-25, owner: "this needs better UI"):** the tabs (Posts, Snaps, Comments,
  Likes, Communities, Governance, Wallet; each a real URL) are the card's bottom row after a hairline, as plain labels with
  the current one in the text colour over a 2px rule on the card's edge (NavTabs `bar`): the page's primary
  navigation, part of the profile. On phones the row scrolls sideways and the current tab is scrolled into view.
  A tab's own choices are SMALL pills in one compact row directly above its list (`ProfileTabControls`): the
  Posts tab's "Own posts | With reblogs" (pt-BR "Próprios | Com reblogs", es "Propias | Con reblogs"), and the
  wallet history's type filter (small pills, one scrolling line, inside the history card). The first card starts
  14px under the profile card plus the 40px control row. Screens: `profile-tabs-1280-en.png`,
  `profile-tabs-{390,360}-{en,pt-BR,es}.png`, `profile-tabs-wallet-360-pt-BR.png` (taken without our database,
  so the list shows its error notice).
- Header (Reddit / X style): a cover band (the profile's cover through the image proxy; a plain band when it has
  none or the image is gone), the 88px avatar over its lower edge, Follow (primary) on the right, or "Edit
  profile" (to the profile editor) on your own profile; display name as h1, @name with the reputation in an outline badge,
  the about line, location · website (nofollow, without the scheme) · joined month, then "followers · following" counts; followers and following open their lists.
- Posts tab: the normal post cards without the author on the meta line. Snaps tab: the normal snap cards (an
  account's own automated snaps are shown on its own profile). Comments tab: a card per reply, "On <post title>
  by @author · age" (both link to the comment in its thread), the body, the compact comment action row.
- Likes tab: the posts and snaps the account liked, newest like first, each in its normal card with a small
  "♥ Liked 3m ago" line above it.
- Communities tab: "N communities", directory rows with the account's role badge (Owner, Admin, Moderator).
- Followers / Following: "Followers of @name", rows of avatar, display name, @name · reputation, about line,
  Follow; Load more.
- An unknown account: "Account not found" in the shell, like an unknown community. A name in capitals redirects
  to the lower-case address.
- Edit profile (`/settings/profile`, 2026-12-23): one card like the post composer: "Edit profile", a line saying the
  profile lives on Hive and other apps' data is kept, then Display name, About, Location, Website, Profile
  picture and Cover image (a link field with an Upload button each), Cancel (back to the profile) and Save
  (primary; disabled until something changed). Field problems show under each field after Save. Saving says
  "Saved. Updating your profile…" and opens the profile once Hive's database has it (at most ~20 s). Metadata
  that is not valid JSON shows a note, and Save first asks "Replace your profile data?" in a dialog. No image
  previews in the form (the profile header shows them after saving).

## Wallet (built 2026-12-22)

Screens: `docs/mockups/built/wallet-*.png` (Night 1280 and 390, Light 1280 and three dialogs at 390, every
dialog state from `/dev/ui`, a busy account and a near-empty one).

**Built, not yet approved** (raise with the owner):
- Wallet page: the profile's Wallet tab (`/@account/wallet`, public, under the profile header and tab bar;
  `/wallet` goes to your own; peakd / ecency `/@x/wallet` links land here). A line with the estimated value
  and the price feed it uses, then one card each for HIVE, HBD, Hive Power (own,
  delegated out, received, effective; voting power, downvote power and RC with "full in N hours"; a running
  power down with weekly amount, next date in UTC and what is left), Savings (balances, the HBD interest
  rate, withdrawals on the way with Cancel), Unclaimed rewards (Claim rewards) and Delegations (outgoing with
  Change / Remove, incoming, coming back).
- Money buttons sit on the card they act on and show only to the owner; visitors see the same numbers.
- History card: filter pills (All, Transfers, Power, Delegations, Savings, Rewards) as links (`?history=`), one
  row per operation with an icon, what happened, the other account (linked), the amount (+ green for money
  in, − for money out), the memo as plain text (encrypted memos say so), "For this post" on rewards, the
  age (exact UTC time on hover), Load more.
- Each action is a dialog (a bottom sheet on phones): the form (asset tabs, recipient, amount with Max,
  memo with "memos are public"), then a mandatory review (from, to, amount, memo, VESTS where it applies, and
  the plain-language notes: cannot be undone, 13 weeks, 5 days, 3 days, active key), then the wallet, then
  "Sent" with the transaction id and Copy. A Google-only user, or a wallet for another account, gets the
  "needs your Hive wallet" panel with the wallets to connect instead of the form.
- Tip on posts, snaps and comments opens the same Send dialog with the author filled in, quick amounts
  (0.100, 0.500, 1.000, 5.000) and a memo linking to the content.

## Governance (built 2026-12-28, branch `feature/governance`)

Screens: `docs/mockups/built/governance-*.jpg` (Witnesses, Proposals and the funding line; Night and Light at 1440
and 360). Every state is in `/dev/ui` → Governance.

**Built, not yet approved** (raise with the owner):
- One page, two tabs: the title "Governance", a line on what it is, Witnesses / Proposals as `LinkTabs`
  (`/witnesses`, `/proposals`). The left navigation's Explore group has a Governance entry (landmark icon).
- **New pattern:** below `lg` (no left navigation, and no room in the phone tab bar) a quiet "Governance"
  button sits beside the Communities directory's title. The owner may prefer another way in (the account
  menu, a Profile page link).
- Witnesses: "Your witness votes" card (log in / n of 30 and votes left with Set a proxy / the proxy, why voting
  is off and Clear proxy), then one card: a name search over the rows shown (with "Look up @name" for a name
  outside them), and rows at every width (never a table): rank, avatar, name, Disabled / Inactive / Your vote
  badges, Vote or Remove vote; a small facts line: votes in HP (compact, exact on hover), version, last block
  (relative), missed blocks, price feed, the announcement (our page for a Hive post, else the site, nofollow).
- Proposals: a card with the daily budget and the funding line, the status pills (Active, Upcoming, Expired,
  All; `?status=`), then rows: #id and title (its post here), Funded / Partly funded / Not funded (or "Starts" /
  "Ended"), Your support, by @creator to @receiver, daily pay · period (UTC dates) · total · votes, Support or
  Remove support. The return proposal is drawn where it falls as a tinted, dashed band, "Funding line: return
  proposal", as other Hive front-ends show the threshold.
- Every vote opens the one wallet dialog (review of exactly what is signed, then the wallet); the row changes at
  once, and the lists are read again after the next blocks.

## Back arrow and going back to a list (built 2026-12-27, branch `feature/back-and-restore`)

Screens: `docs/mockups/built/back-*.jpg` (Night, 1280 and 390).

**Built, not yet approved** (raise with the owner):
- A back arrow on the post page, the snap page and a reply's permalink (`BackLink`). Phones: the approved row
  (arrow, community, Join), the arrow alone with the accessible name "Back". From `sm`: a quiet ghost button
  "‹ Back" above the post card, where the sidebar already shows the community. The label is "Back", not the
  community's name: most of the time the arrow goes back to wherever the reader came from (a profile, search,
  notifications), so naming the community would be wrong.
- What it does: back in the tab's history when the page before is a page of this site (skipping `#comments`
  jumps); otherwise (shared link, new tab, nothing earlier of ours) it is a link to the parent: the post's
  community, else the home feed; the Snaps timeline for a snap; the root post or snap for a reply. Never off-site.
- No sticky compact header on phones: the top bar is already sticky and a second bar would fight it; the arrow
  stays at the top of the post, and the edge swipe covers thumb use.
- Going back to any Load-more list (feeds, Snaps, profile tabs, Saved, notifications, followers, wallet history)
  brings back every page loaded, in the order left (Hot and For you are not re-ranked), at the same scroll
  position, also after the router dropped the page or after a reload. Opening a list anew (Home in the menu, a
  tab, a link) starts fresh at the top.

## Installable app (built 2026-12-23, branch `feature/pwa`)

Screens: `docs/mockups/built/pwa-*.jpg` and `pwa-icon-*.png` (Night, 390 and 1280). Details: `docs/PWA.md`.

**Built, not yet approved** (raise with the owner):
- The app icon is a **placeholder**: "HBR" in the text colour on a Night card tile with a short like-coloured bar.
  No bee, no Hive logo. The owner's logo replaces it in one file (`src/components/brand/app-icon.tsx`).
- Install entry: a Settings card "App" (Install, or on iPhone "How to install" with the three Share steps) and, on
  phones only, a one-line banner sitting on the tab bar from the third visit, closable for good. No popup, no
  banner on a first visit, none in the installed app.
- Offline page: the site name, "You're offline", one sentence and "Try again" on a card in the reader's theme and
  language; it reloads by itself when the connection returns.
- iOS status bar style "default" (dark text on a light bar) rather than translucent: it stays readable in both
  themes, at the cost of a light strip above the Night top bar in the installed app on iPhone.
- In the installed app, links to other sites open in the system browser.

## Composer follow-ups (built 2026-12-27, branch `feature/composer-followups`)

Screens: `docs/mockups/built/composer-cover-chooser-*.png`, `composer-mention-suggest-*.png`,
`composer-tag-suggest-*.png` (Night and Light, 390 and 1280).

**Built, not yet approved** (raise with the owner):
- Cover image: under the post's body, "Cover image" and a row of 80px picture tiles (one per body picture, the
  chosen one ringed with a check), shown only with two or more pictures; default the first. When the post starts
  with a video the hint says the card plays the video and the picture is its still.
- @mention / #tag suggestions: a small floating list under the word being typed (up to 4 people with avatar and
  display name, or 3 topics with their recent-post count), above it when a phone's keyboard leaves no room below.
  Chosen over a strip under the field because the field is tall (posts): a strip at its foot can be far below the
  caret and off-screen behind the keyboard, while the list at the caret stays where the eyes are.

## Video uploads in the composer (built 2026-12-24, branch `feature/video-upload`)

No screenshots yet: every state is on `/dev/ui` → Actions ("Video upload, Short", "Video upload, long video",
"Video upload row").

**Built, not yet approved** (raise with the owner):
- A **Video** tool (clapperboard icon) next to the image tool, in the snap composer (a Short: portrait, at most
  120 s) and in Create post (a long video). Hidden while uploads are off; it rests while a video is attached
  (one at a time). Logged out, the login dialog.
- Under the text, one row: the thumbnail (a portrait box for a Short), "Short" or "Video" with the file name,
  a thin progress bar of what 3Speak confirmed with "Uploading: 37%", "Connection lost at 62%. Trying again…"
  (muted bar), then "Uploaded. You can post now…". Buttons: Cancel upload, Try again (after a failure that a new
  attempt can fix), Change thumbnail, Remove video. A failure says why in plain words (too long for a Short, not
  upright, too large, not a video, the session ended, the service could not be reached).
- The text stays editable throughout; Post waits until the bytes are uploaded; a Short or a video post may go
  without a caption. The video's poster frame is the thumbnail and the post's default cover (the first tile of
  the cover chooser); editing a video post keeps the video and cannot swap it.

## Navigation feedback (built 2026-12-28, branch `feature/navigation-feedback`)

Screens: `docs/mockups/built/navigation-feedback-*.png` (Night, 1280 and 390: a feed tab 40 / 120 / 1500 ms after
the press, and `-before-` frames of the old behaviour); the held-still pending looks are on `/dev/ui` → Navigation, `navigation-feedback-dev-ui-1280-night.png`.

**Built, not yet approved** (raise with the owner):
- Every press answers within about 100 ms. The pressed link or tab takes the current look at once (the old current
  one of the same row steps back) and, if the page is not there after 150 ms, breathes gently (opacity, off with
  reduced motion) until it is.
- Choices that only change the query (feed tabs, New users windows, Snaps filters, search tabs, community and topic
  Hot / New, the profile's Posts / Blog filter, comment sorts, notification filters) swap the list to its skeleton
  at the press; before, the old list stayed frozen for a full round trip with nothing pressed.
- One thin bar (2px, the primary colour) along the top of the window for any navigation still pending after 150 ms;
  prefetched pages never show it. Screen readers hear "Loading" after 1 s.
- Feed tabs and the other pill rows above are now links in a labelled `nav` (`aria-current="page"`), not a
  tablist: they open in a new tab and are prefetched. They look the same. The New users window row moved out of the
  feed's loading area, so it no longer jumps while the feed loads (phones: 4px less padding above it).

## Privacy notice and terms (built 2026-12-25, branch `feature/legal-pages`)

**Built, not yet approved** (no earlier pattern for secondary links):
- `/privacy` and `/terms`: the page title, "Effective <date>" in muted text, then one card with the text in the
  post body's prose (headings, paragraphs, bullets); no sidebar.
- A quiet "Privacy · Terms" row (12px, muted) under the language select at the bottom of the left column
  (desktop only).
- One small muted line at the bottom of the login panel (dialog and `/login`, so phones reach it from the
  Profile tab): "By continuing you accept the Terms of use and the Privacy notice." Also a line in
  Settings → Privacy and under the consent box on the new-account page.

## Interactions (built 2026-12-26, owner approved item 3; branch `feature/interactions`)

"Make it fun to touch": small, quick motion that answers the reader's own press, and nothing that moves on its own.
All of it is transform and opacity (no layout shift, no canvas, no library), timed by one module
(`src/lib/motion.ts`, CSS side in one block of `globals.css`), and switched off in one place under reduced motion
(states still change). Screenshots: `docs/mockups/built/interactions-*.png`.

- **Like.** A press that likes: the heart pops (340 ms, overshoot), a ring and six dots burst from it (420 ms), the
  count's changed digits roll up (240 ms). Unliking rolls the count down, no burst. Keyed off the optimistic state
  and the reader's own presses, so the viewer batch, server state and a rollback move nothing (a rollback is
  quiet). One implementation in `LikeControl`, so every heart (cards, snaps, comments, post page, watch page) has it.
- **Feeds load on by themselves.** Every page-level list (posts feeds and grids, profile tabs, Saved, Likes,
  Snaps timelines, followers lists, notifications, wallet history, a post's top-level comments) reads its next page
  as the reader comes within about a screen of its end, and the new cards are appended below (nothing above moves).
  "Load more" remains as the fallback: shown while a page loads, after a failure as "Try again", after a rate
  limit, and when nothing seems to come; keyboard users reach it by Tab. The end notes are unchanged. Sheets (who
  voted, who reblogged) and in-thread "more replies" stay buttons; Shorts page one at a time.
- **Cards arrive softly.** New cards from Load more, and the first page after a tab or sort change, fade and rise
  8 px, 35 ms apart, all started within 200 ms. A restored list (back / forward) does not animate. The server's HTML
  at first load does not animate either: it is already painted, and fading it in would flash and delay the largest
  paint.
- **"New posts" pill.** Home Hot / New / New users, a community, a topic, Snaps, Following and For you show a brand
  pill ("3 new posts", "20+ new posts", or "New posts" for ranked lists) floating under the tab row, sticky under the
  top bar, taking no room. It checks two minutes after the list is shown, on return to the tab, and at most every
  2.5 minutes while the tab is visible and the reader has scrolled since; never while hidden. Nothing in the list
  changes until it is pressed: then the fresh first page replaces the list (For you never reshuffles under the
  reader) and the page scrolls to the top. Not on profile lists (an author's own posts and snaps), Saved or the
  Videos grid.
- **Skeletons in each section's shape.** Posts in the reader's view (card or compact, from the same `compact:` rules,
  so no flash), snaps as avatar-column rows between hairlines, the videos grid, the watch page (video first) when
  the pressed card leads with a video.
- **Double tap to like** (a finger or a pen): a post card's picture (not a video: its tap plays it), a snap's text and
  pictures (timeline and page), and a post page's lead picture when it is not a link. On snaps and the post page a
  single tap does nothing, so the first tap is never held back and links, mentions, video facades and text selection
  keep working. Only likes, never unlikes; a large heart at the tap point; logged out it opens login.
- **A feed card's picture opens the post** (owner, 2026-12-29; single picture and gallery): a mouse click at once (a
  real link: a modified or middle click opens a new tab); a finger's tap after the 300 ms double-tap window, and a
  second tap inside it likes instead of opening. Gallery arrows, swipes, scrolls and long presses never open it.
  A mouse double-click no longer likes there (the heart is in the action row).
- **Pull to refresh** in the installed app only (browsers have their own), on the lists that have the pill, through
  the same path. `docs/PWA.md`.
- **Small touches.** Pills and video thumbnails sink to 0.985 while pressed; a post card to 0.99 while one of its
  links is pressed (never for its buttons). Save and the vote arrow get a smaller pop (no burst) on the reader's own
  press. The compact / card switch cross-fades (View Transition, 180 ms).

## Findings that shape the design (measured 2026-12-19, last 7 days of root posts)

- 33% of posts have no replies and the median is 1, so cards must not make an empty comment count prominent.
- 79% of posts have an image; almost all are long text (median 2,400 characters): cards show an excerpt and image.
- 28% of posts are in no community (see topic pages above).
- App-generated posts (Actifit alone is 8% of posts) and curation-bot comments need collapsing or filtering.
- After the 7-day payout a vote earns nothing: the Vote action is replaced by the final payout amount.
