# UI design

> **Status: the design language and the main layouts are approved.** New screens follow them and are polished on
> the running site; this file records what was agreed.

## Decisions so far (owner, 2026-12-19)

- **Posts section follows Reddit's current card layout** as closely as Hive data allows: left navigation,
  centre feed of cards, right sidebar with community information.
- **Three separate actions on every post and comment, kept visually apart:**
  - **Like** — a heart with a count. Free and unlimited. This is the interest signal that drives the feed.
  - **Hive vote** — a badge of its own, away from the heart: up arrow, payout amount, down arrow. This is the
    stake-weighted (financial) vote. After the 7-day payout the arrows go and the final amount stays.
  - **Tip** — always available, before and after payout. Sends HIVE or HBD to the author.
- **The feed is the product's differentiator**: ranked by interest (likes, reading time and the other signals in
  `docs/RECOMMENDER.md`), never by payout. No "why am I seeing this" explanation on cards for now.
- **Posts that are not in a community get topic pages** built from tags, so they still have a subreddit-like home.
- **Snaps section follows X's layout** (owner approved the first mock-up 2026-12-19): left navigation, composer
  and one timeline in the centre, right sidebar. Snaps from every microblog app share the timeline, each with a
  "via" badge. Same actions as posts (heart, replies, tip, share, separate vote badge).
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
  - Open detail: the phone action row. As built, it wraps to two lines with the vote badge on the second; the
    mock-up kept one line by moving Save and Share into a menu.
- **Remaining screens** (post composer, profile, wallet, notifications) are not mocked up: they are
  built in the same design and polished on the running site (owner, 2026-12-19). Record what gets agreed here.

- **Author before community on posts (owner, 2026-12-23).** A post's meta line (cards and the post page) leads
  with the author: small avatar and @name in the strong style, then "in <community>" (or "in #topic") in the
  quiet muted style, then the age. It stays on one line: a long community name is truncated, the author never
  is. On a community's own page the cards leave the community out (the header already says it).

## Visual language (owner, 2026-12-19)

**"Night" is the default theme; a light theme ships alongside it.** Both use the same type and shapes, so a theme
is only a set of colour tokens (CLAUDE.md §5). Starting values, from the approved mock-ups:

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

Added when building the kit (task 0.3); all pass contrast, measured in `docs/UI_COMPONENTS.md` "Themes":

| Token | Night | Light | Why |
|---|---|---|---|
| Hover / highlighted row (`accent`) | `#222834` | `#E9ECF0` | hover and menu highlight needed a surface between page and card |
| Form-field boundary (`input`) | `#5F6878` | `#868D99` | the 1px border is 1.3:1; field edges need 3:1 (WCAG 1.4.11) |
| Error (`destructive`) | `#FF8A80` | `#B91C1C` | error text and invalid borders |
| Focus outline (`ring`) | `#9AA3B2` | `#555C69` | the muted text colour, ≥ 6:1 on page and card |

- **Type:** Inter for everything. Card titles 19px semibold; post page title 30px; body 14–17px.
- **Shapes:** cards 14px radius, pills and buttons fully rounded (20px), 1px borders, no shadows. Controls are
  40px high (36px in comment rows); single-line inputs, selects and the search box are pills too, text areas and
  menus use 10px.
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
- The amount is plain text (no chevron any more: the arrows are the way in). While a vote is pending the
  amount shows "≈" with the estimate added.

**Built, not yet approved** (raise with the owner):
- Downvote explainer: the first downvote on a device opens a short dialog (what it does, that it costs downvote
  mana) before the weight control; "Continue" or "Cancel" ("Downvote" when the downvote was chosen on the
  control's tab). Remembered per device.
- Comment composer: Write / Preview tabs, a ghost-button toolbar (bold, italic, link, quote, image), a byte
  counter from 80 % of the limit, Ctrl/Cmd+Enter to post, the draft kept per target on the device for 7 days.
  The post page has an "Add a comment" button that opens it above the thread; Reply opens it inline under the
  comment, indented like a reply; Edit replaces the comment's body in place.
- The author's "⋯" menu on their own comments: Edit; Delete behind a confirmation, disabled with the reason
  when the chain would refuse (replies, votes, paid out).
- A new comment appears at once in the thread with "Posting…", then "Posted" (or "Edited", "Deleted"); a failure
  removes it and keeps the text in the composer.
- Follow / Join toggle: secondary "Follow" / "Join"; once on, a quiet "Following" / "Joined" (pressed state).
  Never shown on your own profile.
- Post composer (`/submit`, 2026-12-22): one card, "Create a post" / "Edit your post"; "Post to" as a searchable
  pill (community picture, "My blog" first, then communities by members, a check on the chosen one); title;
  the comment composer's Write / Preview body at post size (a 320px field, the post page's 17px preview); tags as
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
- Reblogs are not shown yet.

## Snaps (built 2026-12-23)

Screens: `docs/mockups/built/snaps-*.jpg` (Night, 1280 and 390).

**Built, not yet approved** (raise with the owner):
- Snaps timeline (`/snaps`): one column, newest first, only the "Latest" tab
  (For you and Following not built). Each snap: avatar, @author, age, a "via Snaps/Waves/Threads/Sportsbites"
  badge at the end of the line, the body (trailing hashtag runs hidden), the snap action row (on phones tip is an
  icon and share is left out, so the row is one line). Long snaps are not clamped. Accounts marked automated and
  Sportsbites match threads are left out; app-generated snaps (games) are shown.
- Snap composer: a compact card above the timeline (avatar, Write / Preview, "n / 280" counter always visible,
  "Posts to Snaps, so it shows there too."); on phones a round floating button opens it in a sheet. A new snap
  appears at once at the top with "Posting…", then "Posted".
- Snap page: `/@author/permlink` shows a snap (not a post) when the content is a snap, with the replies below in
  the post page's comment section; the sidebar shows the author and "One timeline, every app". The Posts / Snaps
  switch and the left navigation show Snaps there.

## Wallet (built 2026-12-22)

Screens: `docs/mockups/built/wallet-*.png` (Night 1280 and 390, Light 1280 and three dialogs at 390, every
dialog state from `/dev/ui`, a busy account and a near-empty one).

**Built, not yet approved** (raise with the owner):
- Wallet page (`/@account/wallet`, public; `/wallet` goes to your own): a compact heading (avatar, "Wallet",
  @name, estimated value with the price feed it uses), then one card each for HIVE, HBD, Hive Power (own,
  delegated out, received, effective; voting power, downvote power and RC with "full in N hours"; a running
  power down with weekly amount, next date in UTC and what is left), Savings (balances, the HBD interest
  rate, withdrawals on the way with Cancel), Unclaimed rewards (Claim rewards) and Delegations (outgoing with
  Change / Remove, incoming, coming back). The heading is the page's own and can go once the profile layout
  wraps it.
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

## Findings that shape the design (measured 2026-12-19, last 7 days of root posts)

- 33% of posts have no replies and the median is 1, so cards must not make an empty comment count prominent.
- 79% of posts have an image; almost all are long text (median 2,400 characters): cards show an excerpt and image.
- 28% of posts are in no community (see topic pages above).
- App-generated posts (Actifit alone is 8% of posts) and curation-bot comments need collapsing or filtering.
- After the 7-day payout a vote earns nothing: the Vote action is replaced by the final payout amount.
