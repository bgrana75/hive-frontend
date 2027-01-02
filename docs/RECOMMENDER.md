# Recommender — signals, scoring and feed rules

> **Status: direction agreed with the owner 2026-12-19. The logged-out Hot feed's quality rules are built
> (2026-12-20, §12), and "For you" v1 is built on the `feature/for-you-feed` branch, not yet approved (§12 "For
> you").** Every number is a starting value to tune. Decisions and the remaining open choices are in §9.

The feed is the product's differentiator. It ranks by **what a person is interested in**, never by payout.

## 1. Principles

1. **Hive votes and payouts are never an interest signal** and never a sort key. They are financially motivated.
2. **Signals come from behaviour that costs nothing and earns nothing:** likes, reading, saving, following.
3. **Everything is computed from our own database.** HafSQL is only the source the ingest job copies from.
4. **Small data, simple maths.** Hive has about 1,100 root posts a day, so a week of candidates is under 10,000
   rows. v1 scores them in memory per request; no vector database, no ML training.
5. **Reading history is private.** It is stored off-chain, tied to the account, and never shown to anyone else.
   Likes are public (on-chain); views and dwell time are not.

## 2. Signals

| Signal | Source | Weight | Notes |
|---|---|---|---|
| Like (heart) | on-chain custom JSON, indexed | +3 | The main explicit signal. Unlike removes it. |
| Read | our events | +1 to +3 | Dwell time relative to the post's length (§3). |
| Browse a card's pictures | our events (`gallery`) | +1 | Built 2026-12-29 (`READING.gallery`): moving to the second picture or further in a feed card's gallery, without opening the post. A look, not a read: as much as a short read. A post both browsed and read counts the better of the two, never both. Also a response (it cancels ignored impressions). |
| Save / bookmark | our DB | +4 | Strongest intent. |
| Comment on the post | chain | +3 | Bot accounts excluded. |
| Reblog | chain, indexed (`reblog`) | +5 | Built 2026-12-27 (`PROFILE.weights.reblog`). Public, under the user's name, to all their followers, and earns nothing: stronger than a private save (+4) and a like (+3); equal to a follow (+5), but for one post. |
| Tip | chain | +4 | Deliberate, unlike a vote trail. |
| Follow author | chain | author affinity +5 | Feeds the author term, not topics. |
| Subscribe to community | chain | community affinity +5 | |
| Shown but not opened | our events | (fade) | Since 2026-12-25 the response measure: ignored impressions fade an author, community, tag or word gradually; responses cancel them (§12 "Discovery"). |
| "Not interested" | our DB (`not_interested`) | −5, and hides the post | Built 2027-01-02 (`PROFILE.weights.notInterested`): the post's More menu (cards and the post page), logged in, not on one's own post. −5 on its author, community, tags and words, decaying like every signal; never counted in the profile's `signals`. The post is hidden from the reader's feeds at once and For you leaves it out. Undo from the toast, the menu or the Not interested page ("Not interested" below). |
| Own posts (seeding) | our mirror (`content`) | +1 to their community and tags | Built 2027-01-02 (`PROFILE.seed`): topic only, never an author affinity; at most +6 per community or tag from all seeding, at most 5 signals (§12 "Seeded from your own history"). |
| Own comments (seeding) | our reply mirror (`reply`) | +0.5 to the commented post's community and tags | Built 2027-01-02: same caps; the reply mirror keeps 8 days, so only the last week of comments. |
| Mute author / community | chain + our DB | removed from candidates | A filter, not a score. |

Not used: Hive votes, payout, reputation, stake.

**Recorded so far (2026-12-22)** in `interest_signal` (account, kind, target, count, last time), from both signing
routes after a broadcast (`src/domain/signing/after-broadcast.data.ts`): `comment` (target: the post commented
on, counted per comment), `follow` (target: the author; removed on unfollow), `community` (target: the community;
removed on leaving). Votes record nothing. Mute will slot in next to follow (same operation, `what: ["ignore"]`)
as a filter. "For you" (§12) reads the `comment` rows; follows and joins it reads live from the chain instead.

## 3. Reading time

- The client reports time on a post only while the tab is visible and the post is on screen, capped at 10 minutes.
- **Completion** = dwell ÷ expected reading time (words ÷ 230 wpm, plus 4 s per image, at least 15 s:
  `READING.minExpectedMs`, since 2027-01-02), capped at 1.
- Under 5 seconds counts as a bounce (no signal). Completion 0.3 → +1, 0.6 → +2, 0.9 → +3.
- Events are batched and sent with `sendBeacon`, so nothing is lost when the tab closes.

### The `gallery` event (built 2026-12-29 on `feature/photo-carousel`, not yet approved)

A feed card with two or more pictures shows them one at a time (`ImageCarousel`). For a logged-in reader with
personalisation on, `useGalleryReport` (src/components/reading) keeps the furthest picture reached and sends ONE
`gallery` event `{ author, permlink, picture }` (picture 2–10, 1-based) when that browsing ends: the card leaves the
screen, the page is hidden or left, or the card unmounts; browsing it again later reports again only when it goes
further. Seeing the first picture alone is never reported. It goes through the one batching queue; the server keeps
one per post per report at its furthest picture (`compactReport`). Stored in `reading_event` with kind `gallery`
and the picture in the table's one number column (`dwell_ms`, Prisma `value`; `storedValueOf`): no migration. Every
query reads that column by kind (`READING_COLUMNS` in src/domain/reading/reading-columns.data.ts): "opened" means an
`open` or `dwell` only, so browsing pictures does not count as opening the post in the read stats; For you's seen
factor counts it as engagement (the post is not "shown and ignored"). Profile weight: `READING.gallery` (+1).

## 4. Interest profile

One profile per account, three kinds of affinity, each a weighted sum of the signals above:

- **Topic affinity**: per tag and per community. A post's signal is split across its tags (first five) and its
  community. Tags are normalised (lower case, aliases merged). Optional label providers (CombFlow or our own
  classifier) add category affinities when present; the profile works without them.
- **Author affinity**: per author.
- **Language**: share of reading per language, so a Spanish reader is not fed English by default.

Every signal decays with a **30-day half-life**, so the profile follows current interests. Profiles are
recomputed incrementally when events arrive, and fully rebuilt nightly.

## 5. Cold start

- **Logged-out visitor:** a local profile in the browser, built from the same events. It is merged into the
  account on first login. Until there are about five signals, the feed is the popular feed (§7). (Built as a
  gradual ramp: 15 signals over at least 4 authors or joined communities for a fully personal feed, §12
  "Slower confidence ramp".)
- **New login with Hive history:** seed the profile from non-financial on-chain history: community
  subscriptions, follows, communities and tags the user posts and comments in, reblogs. (Built 2027-01-02 from our
  own database only, §12 "Seeded from your own history".)
- **Empty account:** an optional "pick a few topics" step, then the popular feed blended in until the profile
  has enough signals.

## 6. Scoring ("For you")

Candidates: root posts from the last 7 days in the user's languages, minus muted, hidden, already-read and
already-shown-three-times posts.

```
score = interest × quality × freshness

interest  = 1 + topic_match + author_match          (affinities, normalised to 0–1 each, weighted 1.0 and 0.6)
quality   = log-scaled likes, read completions and saves from everyone, with replies by distinct humans
freshness = 0.5 ^ (age_hours / 36)
```

- **Quality never uses payout.** It is how other readers reacted: like rate, average completion, saves, and
  the number of distinct non-bot repliers.
- **Low-effort and app-generated posts** (step reports, templated game posts, cross-post shells) get a quality
  penalty and are bundled, not ranked individually. Detection: app name in metadata plus a body-similarity check.

## 7. Feed rules (applied after scoring)

- No more than 2 posts per author and 3 per community in any 20.
- 1 in 8 slots is **exploration**: a well-received post from outside the user's known interests. This is what
  stops the feed narrowing, and it is how new affinities are discovered.
- Never show a post the user has read. A post shown three times without being opened is dropped.
- The other tabs are simple and predictable: **Following** is chronological; **Popular** is quality × freshness
  with no personal term; community and topic pages offer Hot (quality × freshness), New and Top.

## 8. Snaps

Snaps use the same profile but their own scoring: a 6-hour half-life, author affinity weighted above topic, and
reply-chain context kept together. Details are written when the Snaps section is designed.

## 9. Decisions and open choices

Decided by the owner (2026-12-19):

- **Likes are public by name**, on-chain, and open to other apps (see `docs/LIKES_SPEC.md`).
- **A tip counts as an interest signal.**
- **Candidates come from the last 7 days** for now. Older posts are reached through search and profiles.

Still open:

1. **Does an unlike remove the signal entirely**, or leave a small trace? (Draft: removes it.)
2. **Exploration rate**: 1 in 8 is a guess. Higher means more discovery and more misses.

## 10. Versions

- **v1 (this document):** tag, community and author affinities with the rules above.
- **v2:** "people who liked what you liked" (collaborative filtering on likes and reads).
- **v3:** text embeddings (pgvector) for topic matching beyond tags, and for near-duplicate detection.

## 11. How we will know it works

Tracked from day one, per feed: open rate (opened ÷ shown), average completion, likes per session, and return
rate. A change to weights or rules is kept only if these improve against the previous version. (Built 2027-01-02 as
`pnpm feed:report --measure`, per day and per feed since impressions carry their list: §12 "Measurement report".)

## 12. Implemented so far (2026-12-20): the public Hot and New feeds

Everything tunable is a named constant in `src/domain/feed/feed.ts`; the moderation bits are in
`src/domain/content/content.ts`. The facts come from the ingest (docs/INGEST.md).

**Filter (both tabs), the one rule `IS_PUBLIC_POST` in `src/domain/post/post.data.ts`:** root posts, not deleted,
not NSFW (tag or community), and no `MODERATION` bit: community mute, restricted-community non-member, author
below hivemind's grey reputation line, author muted in the community, hidden, author on a shared mute list
(`hive.blog`, `plentyofphish`). Reputation is used only here, as a spam filter, never as quality.

**Hot score:** `quality × penalty × freshness`.

- `quality = 1 + ln(1 + 3·likes + 3·engaged repliers + 1·one-liner repliers)`. A replier is a distinct account
  other than the author and not an automated account (detector in docs/INGEST.md §5); engaged = wrote at least
  one reply of 8+ words. This is §6's "distinct non-bot repliers" with replies weighted by substance; likes,
  completions and saves join when they exist (likes have no on-chain data yet, so today the term is 0). Since
  2027-01-02 only likes by counted readers count here ("Counted readers" below); the like count shown is every like.
- `penalty` multiplies: recurring series (3+ posts by the author with the same title, dates and numbers blanked,
  in 7 days) or templated body (2+ with the same body fingerprint) ×0.5, once; author is an automated account
  ×0.3; chat room (30+ human replies, 60 %+ one-liners) ×0.6.
- `freshness = 0.5 ^ (age_hours / 36)`.

**Caps (Hot only):** at most 2 posts per author and 3 per community in any 20 consecutive items (`capPage`). A post
that does not fit waits and is shown as soon as it fits; when nothing fits, the best waiting post is shown anyway,
so every candidate appears exactly once. The cap state travels in the cursor, so "load more" gives the same
sequence as one long page.

**Scopes (2026-12-23):** the same Hot and New, filter and caps serve the home feed, a community's page and a
topic's page (`PostScope`, `scopeFilter` in `post.data.ts`). Inside one community the per-community cap is off
(every post shares it, so it would cap the whole feed); the per-author cap stays. A topic keeps both caps. A
community's Hot starts with its pinned posts (from hivemind), which pass the same public-post rule.

**New stays purely chronological** (with the same filter, no caps, no penalties): it is the tab for seeing
everything as it arrives (§7 "simple and predictable"); caps would reorder it, and a penalty would hide a
series post that a reader of New expects to see in its place.

**Following (built 2026-12-22, `src/domain/feed/following.ts` and `following.data.ts`) is unranked:** posts by
the accounts the logged-in user follows on Hive (their on-chain list from HafSQL, plus follows made here and not yet
indexed), newest first. The same `IS_PUBLIC_POST` filter applies, plus the user's own
mutes; no Hot score, no caps and no series / templated / automated-author / chat-room penalties, because the user
chose these accounts. **Reblogs (built 2026-12-27):** the feed is entries, as hivemind's own feed is: the followed
authors' root posts (at their creation time) and the posts the followed accounts reblogged (at the reblog time,
from our `reblog` index), merged by `entriesPage` (`post.data.ts`). A post with several entries appears once, at
its earliest (it never moves down, a page never repeats it); its card says "Reblogged by @first and n others" (the
followed rebloggers, oldest first), and nothing when its author is followed. Reblogged posts by muted or
list-muted accounts, and the viewer's own posts, are left out (`rebloggedExcluded`). Only mirrored posts can
appear: a reblog of a post older than the mirror's 30 days is left out (3 of 1,270 reblogs in a day, HafSQL
2026-12-24; fetching them by key per page would cost a HafSQL read per request for almost nothing). Mute lists the user follows (`follow_muted`) are applied too (built 2026-12-23), as hivemind's own feed
does (`muted_accounts_by_id_view` = own mutes ∪ the lists' mutes), even to accounts the user follows; blacklists
(`follow_blacklisted`) are labels in Hive front-ends, never a filter, so they are not read. The same set applies everywhere
(built 2026-12-28), through the ONE `mutedAccounts(graph)` (`following.ts`, own mutes ∪ list mutes):
**Following** (authors, rebloggers and reblogged authors), **For you** (`viewer.muted`; exploration slots come from
the same ranked list, so they too), **notifications** (the actor rule; the unread badge counts the same filtered
first page, so badge and list agree), and **comments and snaps** in the browser: threads and timelines are shared
public caches, so the viewer batch (`muted: [authors on the page]`, at most `MAX_VIEWER_MUTE_AUTHORS` 200 per request,
the client splits more) answers only which of those authors the viewer mutes, from the cached follow graph (no read of
its own), never the whole set (two lists hold ~1,900 accounts). Comments by them fold behind one quiet row per list
("N comments from muted accounts hidden · Show", the shared `FoldRow`, as automated comments; the open permalink's
comment never folds), timeline snaps each fold in place (`FoldedSnap`); a profile's own Snaps tab shows its author.
Logged out: nothing is asked or folded. Degraded graph (Hive API fallback) whose list mutes could not be read: only the
own mutes apply; an unreadable graph: nothing is hidden, nothing errors.

**Past the mirror** (built 2026-12-27): a community's and a topic's **New** go on past the mirror's 30 days on
the chain, as an author's posts do (`archivePage`; queries, cost and limits in docs/HAFSQL_NOTES.md §18). The first
page is the mirror's alone, so it never waits on HafSQL; when it holds less than a page, the next page is read at
once and streams in behind it. "You're all caught up" then means the chain has no more. Chain rows keep the
mirror's public rule in its pure form (`isHiddenPost`: deleted, NSFW by tag or community, every moderation reason
hivemind reports) and the scope's own filter (the community; the topic's normalised tag and no cross-posts), and
community cross-posts show as their originals, as in the mirror. What differs on old rows: reblog counts are
not shown (our index keeps 180 days and is not read for them), likes come from our index (0 when none), read
stats and Hot inputs do not apply (New is unranked); on the Hive API fallback, posts hidden only by a shared mute
list cannot be known (`listed` unknown) and stay; pinned posts are the page's own row, not repeated. Viewer mutes
are applied in the browser as on every card. **Hot** stays on the mirror (it ranks this week with our own
inputs); when a community's or topic's Hot ends, its last line says older posts are in New and links there
(`Feed.hotEnd`), and an empty Hot says the same instead of "No posts yet". Home New, Videos and the profile Blog
view still end at the mirror's window.

**A profile's Posts tab** has two views (built 2026-12-27, `?view=blog`, `ProfilePostViewTabs`): Posts (the
account's own root posts, the default, with the archive past the mirror) and Blog (its posts and reblogs, as Hive
front-ends' profile blog, through the same `entriesPage`; the mirror's 30 days only). A filter on the one tab, not
a new tab: the tab bar is approved, and Blog is the same list with reblogs added.

**Reblogs in Hot (report only, not built):** a reblog count is now on every mirrored post (`reblogCount`). It is
not a Hot input. If it becomes one, the proposal is a small quality term counting distinct rebloggers who are
not automated accounts and not the author (289 of 1,270 daily reblogs are self-reblogs, which the index already
drops), capped like the engaged-replier term, so a reblog ring cannot lift a post far.

**Deliberate deviations from §6–7:**

- Low-effort and app-generated posts are penalised, not bundled into one card (bundling needs a UI pattern).
- App-generated detection uses the author's own repetition (title series, body template, automated author),
  not the app name: on 2026-12-20 app names did not separate templated posts (one `ecency` or `peakd` app
  covers both kinds; `actifit` reports are human-written with a template title, which the series rule catches).
- Series and templated are one fact seen two ways, so their penalty applies once.
- The community cap does not apply to posts in no community.

**Where it is still weak (2026-12-20 data):** with likes at zero and most posts having 2–5 repliers, quality sits
in a narrow band (about 2.5–5), so freshness decides most of the order and the top is "recent posts a few
people answered". Reply counts cannot tell a thoughtful thread from a friendly one. Weekly series (less than
three in 7 days) are not penalised. Curation-notice comments by community accounts are excluded only when
templated enough to be detected. Reading time and likes, once collected, are the real fix.

### Automated accounts: scoring versus what a viewer sees (built 2026-12-23 on `feature/automated-filter-setting`, not yet approved)

`automated_account` (the detector, INGEST.md §5; overrides in `AUTOMATED_ACCOUNT_OVERRIDES`, feed.ts) is used two ways:

- **Scoring, never switchable.** Automated replies do not count as human repliers (`AUTOMATED_REPLIER`, Hot's
  quality, `humanReplyStats`), and an automated author's post takes the ×0.3 penalty (`PENALTY.automatedAuthor`),
  in Hot, For you and search. New users leaves automated authors out of its candidates. These keep bots from
  inflating rankings; a viewer's setting never changes them.
- **What the viewer sees: "Hide automated comments and snaps"** (Settings → Content, on by default,
  `src/domain/content/content-preference.ts`, table `content_preference`, delivered with the viewer batch):
  - Comment threads (post and snap pages): the thread is the same cached data for everyone, with each comment
    flagged `automated`; `CommentList` folds them behind "N automated comments hidden · Show" (setting on) or
    shows them with the same row to fold them (setting off). Browser-side only.
  - Snaps timeline: leaving automated accounts out stays in SQL (`publicSnapRule(true)` = `IS_PUBLIC_SNAP`) for
    the shared first page. A viewer with the setting off gets the timeline's second public variant
    (`publicSnapRule(false)`, cached the same way, keyed by that one boolean, never by user) through
    `loadMoreSnaps(null, filter, false)` once their setting is known, and Load more stays in it. Auto threads
    (`AUTO_THREADS`) stay out either way: they are a layout rule, not a bot rule.
  - Not switchable (yet): notifications (`HIDE_AUTOMATED_ACTORS` per kind; the per-kind settings already decide
    what shows), search results and the post feeds (automated authors are demoted by scoring, not hidden).

Measured 2026-12-23 (live mirror, last 7 days): 51 automated accounts (49 detected, 2 manual). Of 32,388 replies
under 7,991 posts, 8,045 (24.8 %) are automated; 3,781 posts (47 %) have at least one (2.1 on average, median 1,
at most 114). Under snaps: 137 of 2,213 replies (6.2 %), on 115 of 4,400 snaps. The Snaps timeline hides very
little: 5 of 626 snaps in 24 hours (45 of 4,366 in 7 days, ~1 %), 0.16 per 20-snap page, never more than 1.

### New users (built 2026-12-23 on `feature/new-users-feed`, not yet approved)

**Where:** the home feed's fifth tab, `/?sort=new-users` (`FEED_TABS`; home only, by `feedTabsOf`), with a
second row of pills for the account-age window: last month (default, no parameter), 3 months
(`&joined=3m`), 6 months (`&joined=6m`) (`NEW_USERS_WINDOWS`, URLs only through `routes.newUsersFeed`). The
left navigation's "New users" (sprout icon) links there. Public: the same for everyone, cached half a minute
per window like Hot, works logged out.

**What:** public posts from the mirror (its 30 days) whose author's Hive account was created in the window,
newest post first. The window is about the account, not the post: `newUsersSince` goes back 1, 3 or 6
calendar months to the same day and time (UTC; the day clamped to a shorter month's end; an account created
exactly then is in). Account ages come from our own `account_age` table (INGEST.md §7b), never from HafSQL at
request time.

**Rules** (`src/domain/feed/new-users.ts` / `new-users.data.ts`; `newUsersFilter` is the one place they become SQL):
- every public-post rule unchanged: `IS_PUBLIC_POST` (deleted, NSFW, the moderation mask);
- automated accounts left out (`automated_account`);
- empty shells left out: fewer than `NEW_USERS.minWordsWithoutImage` (10) words AND no image;
- the per-author cap (`CAPS.perAuthor` in any `CAPS.window`) through the shared `capPage`; the per-community cap
  is off, since newcomers cluster in a few welcome communities (Threespeak, Town Square) and the cap would bury them;
- nothing about payout, votes, reputation or stake.

Each card carries a "New · n days" badge (`PostSummary.newAuthorDays`, set only here; shown by `PostMeta`).

**Measured on the live mirror, 2026-12-23** (it held 10.7 days of posts: 12,009, ~1,126 a day; ages from HafSQL):

| Window | New authors in the mirror | Public posts | After the empty-shell guard | Per day | Authors posting | Top 10 authors' share | Most posts by one author |
|---|---|---|---|---|---|---|---|
| 1 month | 402 | 859 | 839 (−2.3 %) | ~79 | 351 | 14 % | 16 |
| 3 months | 563 | 1,482 | 1,455 (−1.8 %) | ~136 | 484 | 15 % | 43 |
| 6 months | 677 | 2,004 | 1,977 (−1.3 %) | ~185 | 586 | 12 % | 43 |

Of the public posts in the month window: no automated authors, 27.8 % under 50 words (17.8 % under 20; most
of those carry images), 1.8 % series or templated, 4 authors posting 4+ times a day (5.4 % of posts).
Moderation already hides 2.1 %. With a 30-day mirror these counts roughly triple.

**Why newest first, not Hot:** the feed's purpose is to give newcomers a first audience. Hot rewards replies
and engagement a newcomer has not earned yet, so it would show the same few posts that already got
attention. The per-author cap keeps one eager newcomer from filling a page.

**Not built (proposed):** leave out series and templated posts (1.8–3.5 %); hide accounts younger than a day
(throwaway spam); a per-author daily limit stricter than the cap (the 6-month window has authors with 43
posts in 10 days). All need the owner's call on what a newcomer may post.

### For you (built 2026-12-24 on `feature/for-you-feed`, not yet approved)

**Where:** the home feed's fourth tab, `/?sort=for-you` (Hot, New, Following, For you; `FEED_TABS`). `/for-you`
redirects there and the left navigation's "For you" links there and is highlighted on it. Logged out the tab
invites to log in. It is per user and never enters a shared cache (like Following); the public pages stay ◐.

**Score** (`src/domain/feed/for-you.ts`, every weight in `FOR_YOU`; the profile in
`src/domain/interest-profile/interest-profile.ts`, weights in `PROFILE`, `READING` and `RESPONSE`). Revised
2026-12-25 on `feature/for-you-discovery` (see "Discovery" below):

```
score        = interest × popularity × penalty × freshness × read × discovery × author_fade × seen
interest     = 1 + confidence × (1.0 × topic_match + 1.0 × term_match + 1.0 × author_match + 0.6 × network_match + 0.5 × followed)
popularity   = Hot's quality ^ α,   α = 1 − confidence × (1 − 0.5)      (Hot's quality counts half as much, in log terms)
penalty, freshness = Hot's, unchanged (no payout, no votes)
read         = read quality ^ confidence                                (anonymous counts, read-quality.ts)
discovery    = 1 + confidence × 0.25 × (1 − readers ÷ budget) for a discoverable post, else 1
author_fade  = the reader's response measure for the author (RESPONSE)
topic_match  = max(community affinity ÷ strongest community, best tag affinity ÷ strongest tag)   0–1
term_match   = min(1, Σ matched word affinity ÷ strongest word ÷ 1.5)                            0–1
author_match = author affinity ÷ strongest author                                                 0–1
network_match = the author's network strength ÷ strongest (0 for a followed author; "Network")    0–1
confidence   = min(1, signals ÷ 15, breadth ÷ 4)   a thin or narrow profile bends Hot only a little ("Slower confidence ramp")
breadth      = distinct authors with a positive affinity (responded to or followed) + joined communities
seen         = 0.7 ^ (times shown and not opened)
```

With an empty profile (cold, off) confidence is 0: α = 1 and every new factor is 1, so the order IS Hot. Author
weight was 0.6 (§6); it is 1.0 since 2026-12-25 so an author the reader keeps responding to reaches the first screen
with a quiet post (at 0.6 such a post lost to an unrelated post with two likes and two replies).

Left out: the viewer's own posts, authors they mute on Hive, posts they marked "Not interested" (since 2027-01-02, with personalisation on or off), posts they opened or liked (since 2027-01-01, "Fresh on
reload" below), posts shown 3 times without being opened, authors under the reputation floor (below, unless followed), and everything `IS_PUBLIC_POST` already
removes. Candidates are Hot's snapshot, which is already EVERY public post of the last 7 days (about 7,100), with
the discovery facts joined (length, author reputation and account age, stored words, reading counts).

**Slots:** before the caps, the pager gives pick slots, each the best waiting post of its pool (or the natural
next post when it already is one): position 2, 6, 10 … (1 in 4) a **followed** author's post younger than 72 h;
position 4, 12, 20 … (1 in 8) a **discovery** post; position 8, 16, 24 … (1 in 8) an **exploration** post, the
best waiting post that matches nothing (no topic, term, author, follow) and is well received (Hot quality ≥ 1 + ln 7).
None of them with an empty profile but exploration. **Caps:** the same `capPage` as Hot (2 per author, 3 per
community in any 20) runs over that interleaved order. The cursor carries the first page's clock, the keyset
position, the cap state and up to 40 picked ids (`pulled`; a cursor of the old shape decodes as a first page), and
since 2027-01-01 the list's part (fresh or caught up), whether the divider was placed and the browser's just-shown
note (below); its own length limit `FOR_YOU_CURSOR_MAX_LENGTH` (4,096: every list at its maximum is about 2,500).

**Profile:** one row per account in `interest_profile` (authors, communities, tags, terms as JSON maps; the
faded authors; signal count), built by `buildInterestProfile` from:

| Signal | Points | Source |
|---|---|---|
| Like | 3 | the like index (`like`) |
| Save | 4 | `bookmark` |
| Reblog | 5 | the reblog index (`reblog`; made here or on any front-end) |
| Comment on a post | 3, once per post | `interest_signal` kind `comment` |
| Reading | 1 / 2 / 3 at completion 0.3 / 0.6 / 0.9 (§3: words ÷ 230 wpm + 4 s per image, at least 15 s; under 5 s nothing; dwell capped at 10 min) | `reading_event` dwell |
| Pictures browsed on a card | 1 from the second picture on (`READING.gallery`); with reading, the better of the two | `reading_event` gallery |
| Shown, never opened | no points: the response measure's (below) | `reading_event` impressions |
| "Not interested" | −5 (never a signal in the count) | `not_interested` |
| Follow an author | author +5 | HafSQL follow list + pending follows, added at request time |
| Join a community | community +5 | HafSQL subscriptions + pending joins, added at request time |

Each signal goes to the post's author and community, is split evenly over its first 5 tags and over the post's
stored words (`content_term`, best first, summing to one post), decays with a 30-day half-life, and is read back
180 days at most. The viewer's own posts count for nothing. Only positive
affinities are kept, at most 200 per map. Follows and joins are not stored, so an unfollow is reflected at once.

**When the profile is rebuilt:** a like or reblog seen by the ingest, a save, a "Not interested" mark or undo, a comment, a report with opens, dwell or a gallery event, or
turning personalisation back on marks it dirty; the ingest stream `profiles` (light pass, docs/INGEST.md) rebuilds
up to 50 dirty or day-old profiles per pass. A user with no row yet gets one built inside their first For-you
request. Impressions alone do not mark it (the seen factor reads them live).

**Cold start and off:** a logged-in user with no signals gets exactly Hot with exploration slots and a quiet hint
("Like and save posts you enjoy …"). With personalisation off (Settings → Privacy) the tab is Hot with exploration
and a note linking to Settings; nothing is collected.

**Measured (2026-12-24, `pnpm feed:report --for-you src/jobs/for-you-fixture.example.json`, live mirror, from a
laptop over an SSH tunnel):** 7,436 candidates; loading them 546–1,011 ms (in the app this is Hot's cached
snapshot, `getHotCandidates`, shared with Hot, so a request does not pay it); ranking, exploration and caps for the
first page 14–22 ms in memory. The per-user reads (profile row, reading events by the (account, created_at) index,
saved state) could not be measured: the tables exist only in the migration, which was not applied to the live
database.

**Deliberate deviations from §2–7 in v1:**

- Tips are not signals yet (no data for them); reblogs (2026-12-27) and "Not interested" (2027-01-02) are; language (§4) is not used.
- §5's browser-side profile for logged-out visitors is not built: logged out the tab invites to log in. A new
  account starts from its follows, joins, likes, comments, reblogs and, since 2027-01-02, its own posts and comments
  (§12 "Seeded from your own history").
- An unlike is reflected at the next rebuild (at most a day; the like index marks dirty only on new likes).
- Profiles are rebuilt whole (they are small), not updated incrementally.
- §11's per-feed metrics: since 2027-01-02 impressions carry the list that showed them (`reading_event.source`,
  `FEED_SOURCES`), and the measurement report splits by it; impressions stored before are "unknown".

**What is stored, in plain words (shown to the user in Settings → Privacy):** which posts were shown to you in a
feed, which you opened, and how long you read them while the page was in front of you (at most 10 minutes per
post). It is kept on our server, never on the blockchain, tied to your account and never shown to anyone. Raw
records are deleted after 90 days; the summary of your interests is kept until you clear it. Logged out nothing is
recorded. You can turn personalisation off (nothing more is recorded, For you becomes the same for everyone) and
clear your reading history (every record and the summary are deleted; likes and saves stay, they are yours).


### Discovery (built 2026-12-25 on `feature/for-you-discovery`, not yet approved)

The owner's goal: For you should **discover good posts that got no attention**, not reorder what is popular.

**The pool was never the problem.** Hot's candidates are already every public post of 7 days; quiet posts lost on
score (Hot quality 1 against 4–5 for popular posts, while interest was at most 2.6). So the change is in scoring
and slots, plus three new facts per candidate, all read by primary key in the shared, cached snapshot (no per-user
query, no HafSQL at request time).

**Terms ("what kind of tech or travel"):** `src/domain/interest-profile/terms.ts`. The ingest's `terms` stream
recounts, daily, how many root posts of 30 days contain each word of `content.search_vector` (`term_frequency`,
`ts_stat`, about 1 s; 63,576 words in 3+ of 14,485 posts on 2026-12-25) and stores each recent post's 10 best words
by tf-idf ((1 + ln count) × 2 in the title × ln(N ÷ docs)) in `content_term`. Guards: stop words in English,
Portuguese and Spanish (folded as the vector stores them), greetings and season words, Hive boilerplate and app
footers ("posted using", front-end names), non-words; generic words in more than 6 % of posts ("hive" 33 %, "using"
17 %, "photography" 15 %); noise in fewer than 3; a post's words share one post's points; a word enters a profile
only from posts by 2+ authors (signatures, one long post); 60 words per profile. Matching is in memory against the
candidate's stored words: no request-time full-text query (a GIN query per request measured 160 ms for 30 words,
mostly re-reading vectors, so it was dropped). No stemming: the vector uses the `simple` config; "japan" and
"japanese" are different words. Stemming per language would need a second vector (or re-indexing) and a language
we trust per post; not worth it before the tf-idf words prove themselves.

**Read quality** (`src/domain/feed/read-quality.ts`): from `post_read_stats` (the `read-stats` stream: per post,
distinct logged-in readers shown or opening it, readers who opened it, the sum of their completion (the profile's
own rule, floor included, through the one SQL twin `READING_SQL.completion`), from `reading_event` of 7 days; the author's own events, accounts with personalisation off and, since 2027-01-02, accounts that are not counted readers ("Counted readers" below) left out; rebuilt whole
every full pass, so a cleared history stops counting within 5 minutes; the privacy notice says so). Open rate and
completion are smoothed toward the site's averages with 10 pseudo-readers and combined as
√(open rate ÷ p₀ × completion ÷ c₀), clamped to [0.5, 2]; exactly 1 without data. Aggregate only: no account in the
table, nothing shown to anyone. **Hot does not use it yet** (proposal: later, as a separate change, once enough
readers make the counts meaningful; Hot is public and the same for everyone, so a small sample would be easy to game).

**The discovery loop:** a post is *discoverable* when it matches the profile (topic or term ≥ 0.3), is quiet (Hot
quality under the exploration bar), has no Hot penalty (automated, series, templated, chat), has substance (not an
empty shell, and 50+ words or 2+ images), its author's reputation is known and at least 25, it is not by a followed
author (they have their own slot), and fewer distinct readers than its budget were shown it: 30, or 10 for an
account under 30 days old or of unknown age. It gets a boost shrinking from ×1.25 to ×1 as readers are shown it, and
it may fill a discovery slot. Each author gets that for **one post per day** (their best). After the budget the
boost is gone and read quality decides: a post readers skip sinks to ×0.5, one they read rises to ×2.

**Spam and junk safeguards for quiet posts** (owner, 2026-12-25: "give new users a chance … maybe a minimum
reputation"):

- **Reputation floor, never a ranking term.** `CONTENT_FLOOR.minReputation` = 25 in feed.ts: accounts start at 25 and
  only downvotes push one below it, so honest newcomers pass and community-flagged accounts do not. Reputation is
  built from votes and votes are not an interest or quality signal here; it is used ONLY to exclude (For you leaves
  such authors out unless followed; discovery also needs it known). Measured 2026-12-25 over the 2,030 authors of
  public posts in 7 days: 146 at exactly 25 (132 of the 276 accounts under 30 days old), 34 below 25 (72 posts, 1 %),
  none below 0 (hivemind's grey line already hides those, `MODERATION.lowReputation`). Stored as
  `account_age.reputation`, refreshed daily for authors of the window by the `reputations` stream.
- What already applies: `IS_PUBLIC_POST` (community mutes, muted role, hidden, hivemind's grey line, the shared mute
  lists `hive.blog` and `plentyofphish`, NSFW), the automated-author, series and templated penalties (near-duplicate
  titles and bodies by fingerprint), the per-author cap. Discovery adds: no penalised post, the empty-shell rule
  shared with New users (`CONTENT_FLOOR.minWordsWithoutImage`, `isEmptyShell`), a substance floor, one boosted post per
  author per day (a burst of posts buys one), smaller budgets for new accounts (a farm of new accounts buys 10 readers
  each per day). Other blacklists (hivemind exposes only the mute lists followed above) were not added.
- **Worst case for a spam post that passes every guard:** at most its budget of distinct readers with the boost (10
  for a new account, 30 otherwise), plus the overshoot of one `read-stats` interval (5 minutes of traffic); each
  reader sees it at most 3 times before it is dropped for them (`seen`), and only once a day per author is boosted.
  So at most 30 × 3 = 90 boosted impressions (30 for a new account) per post, one post per author per day. After
  that, with no opens or reading, read quality takes it to ×0.5 and it competes on interest × popularity like any
  quiet post, which fades with freshness (36 h half-life).

**Response and fatigue: one per-author measure** (owner: "if we show a certain user … and I never stop … slowly
stop showing that user"; "same way that authors I like and read should show more"). `RESPONSE` in
interest-profile.ts: per author, community, tag and word, impressions of posts never opened (at most 3 per post)
against responses (opening, browsing the card's pictures, like, save, comment, reblog), all decayed with the profile's 30-day half-life. Responses
build the positive affinities and each cancels 5 ignored impressions; beyond that and a grace of 5, the key fades:
factor = floor + (1 − floor) × e^(−excess ÷ scale). Authors: scale 8, floor 0.05 (13 ignored impressions → ×0.40, 21 →
×0.18, 29 → ×0.09), never below 0.6 for a followed author; communities, tags and words: scale 25, floor 0.4, applied
to their stored affinity. It replaces the old −0.2 "shown, never opened" points (one mechanism, not two). A Hive vote
is **not** counted as a response: it is read from HafSQL per vote, which the profile rebuild does not do, and votes
stay out of every signal; a reader who only votes will see that author fade slowly, and any open or like lifts it.
There is no viewport-dwell signal on feed cards ("stopped on a card without opening"): the `ImpressionMarker` fires
once when a card is first seen. Adding it would mean a second marker measuring visible time per card, batched like
impressions, and a weak response weight; not built.

**Followed authors:** a fresh post (under 72 h) by an author the reader follows takes every 4th slot when one is
waiting (subject to the per-author cap, opened posts left out), with the follow weight 0.5 on top of the follow's
author affinity. Reblogs by followed accounts are NOT in For you (they are in Following, which stays complete and
unranked). A "From someone you follow" label on those cards is a proposal only.

**Measured 2026-12-25** (read-only, live mirror, laptop over an SSH tunnel; the migration not applied, so the new
facts were computed in memory by a scratch harness exactly as the streams would): 7,129 candidates; the candidate
query on the server 55–74 ms (the account_age join adds about 1 ms; content_term and post_read_stats are joined
the same way by primary key); ranking and the first page 45–55 ms in memory (was 14–22 ms: three more factors and
the cross-candidate rule). Words for one post: about 6 ms (unnest of its vector), so the `terms` stream's backlog of
30 days (~14,500 posts) is about 90 s of database time spread over 37 passes of 400, then a few posts a pass. The
fixture's top 40: 27 discovery, 6 topic, 2 followed, 5 exploration; 30 "hidden before" (Hot rank over 100, at most 2
likes plus repliers, or under 1 HBD); 19 not in the previous formula's top 40. The owner's own profile (`mengao`,
consented, read-only): 25 discovery, 10 followed, 5 exploration; 32 hidden before; 22 new to the top 40. Dials if
that is too much discovery: `FOR_YOU.popularity.minExponent` (0.5) and `FOR_YOU.discovery.boost` (0.25).

### Fresh on reload (built 2027-01-01 on `feature/for-you-fresh`, not yet approved)

The owner: "when I reload, bring a new set of posts? … it's like instagram, if I reload a feed, I might never find
again a post I saw there." So a reload or a new visit of For you (a new history entry) starts with posts the reader
has not been shown yet; back / forward still restores the exact list (the list memory, unchanged). Only for signed-in
readers with personalisation on: with it off, or with no reading history, nothing is held back and For you is as
before. Rules and constants in `src/domain/feed/for-you.ts` (`FOR_YOU.seen`, `withListFacts`, `isHeldBack`,
`splitFresh`, `forYouFeedPage`); the DAL is `for-you.data.ts`.

- **Held back about a day** (`FOR_YOU.seen.holdBackHours` = 24): a post shown (an impression) and not opened less
  than 24 h before the list's clock is held back from the fresh part. So a reload, the evening's visit and the next
  morning's first look each start with posts not shown yet, and a post scrolled past yesterday can come back today
  instead of being lost. After the hold it returns to the fresh part with the existing seen factor
  (0.7 per time shown, dropped after 3): "returns with a reduced score". Shorter (a few hours) would bring this
  morning's posts back at lunch; longer would hold back most of the window's quiet posts for a reader who scrolls a lot.
- **Never again once dealt with:** a post the reader opened, read or whose pictures they browsed (reading events,
  as before) or **liked** (our like index, `likedContentIds` in `src/domain/like/liked.data.ts`, by
  `like (account, liked_at)`) is left out of For you (exclusions `opened`, `liked`). **Votes are not used:** the
  viewer's votes exist only on the chain (HafSQL / the Hive API, read per page for the vote buttons); leaving voted
  posts out would need a request-time chain read per candidate window, which For you never makes. A reader who only
  votes sees a voted post again at most as the held-back / demoted rules allow.
- **"You're caught up":** the list is the fresh posts first, in their usual order with every slot (followed,
  discovery, exploration) and the caps, then, under one divider (`CaughtUpDivider`), the held-back posts in their score
  order, so it never ends empty. The held-back part continues the slot positions and the caps' window (the last 19
  shown), so a favourite author's held-back post does not land next to their fresh ones. Load more works across the
  divider; the page DTO names the first post under it (`PostFeedPage.caughtUpAt`) and the divider is placed once.
- **One list, one snapshot:** every page of a list reads the reading history, likes and clock of its first page
  (`asOf` in the cursor: events and likes before it count, later ones do not) and the first page's just-shown note
  (in the cursor). The impressions recorded while scrolling that list therefore neither reshuffle nor drop anything
  on its later pages; tests: `for-you-fresh.test.ts` (pages of any size give one sequence across the divider),
  `for-you.data.test.ts` (later pages ignore a newer note; history read before the first page's clock).
- **A quick reload:** impressions go in batches (every 10 s or 20 events, and on page hide by `sendBeacon`, as
  before), and on a reload the old page's beacon is sent as the new request starts, so the last cards may not be
  stored when the reload is ranked. The browser therefore also keeps the mirror ids of the last 30 cards it reported
  in a first-party cookie, `just-shown` (`JUST_SHOWN` in src/domain/reading/reading.ts: ids only, no account, 2 minutes,
  only while events are collected, deleted on logout), written the moment each impression is queued, so it rides on
  the reload request itself. The first page counts those posts as shown at its clock (at least once, never twice).
  The reload request carrying list-memory keys was the alternative; a document reload can carry nothing but cookies.
- **Guards kept:** the split happens after ranking and exclusions, so discovery, exploration and followed slots, the
  discovery boost's one-post-per-author-per-day and reader budgets, the reputation floor and both caps apply to the
  fresh part exactly as before; the held-back part is ranked the same way. Ranking is by interest, never payout.
- **Report:** `pnpm feed:report --for-you` flags rows under the divider `caught-up` and prints a "seen rules" line:
  candidates held back, how many of them the top would have shown without the hold, how many came back demoted, where
  the divider falls, and what opened, liked and shown-too-often removed. `--reload` simulates a reload after the
  first page was seen.
- **Measured (2027-01-01, local PGlite with synthetic data, not the live database):** 627,000 events (a heavy
  reader with 2,139 in 7 days), 300,000 mirror rows: `seenStats` with the last sighting 7 ms (bitmap scan of
  `reading_event (account, created_at)`, nested loop on `content (author, permlink)`); the likes read 0.1 ms
  (`like (account, liked_at)`). No new index or migration.

### Measurement report (built 2027-01-02 on `feature/feed-signals`, not yet approved)

`pnpm feed:report --measure [days]` (default 14, at most 90, the reading retention; `MEASUREMENT` in
src/domain/feed/feed-measurement.ts, the query `readFeedMeasurement` in feed-measurement.data.ts): one line per UTC day
and source (the list that showed the post), aggregated inside the database.

- **Unit:** one reader shown one post on one day (an impression event; the author's own left out), attributed to
  the list of its **first impression that day** (`READING_COLUMNS.firstSource`). Its open, reading, like, comment and
  follow that day go with it: an open is credited to the list that first showed the post. A post shown in two lists
  the same day counts once, for the first (no double counting; the second list's share is understated).
- **Per line:** distinct readers, impressions, open rate (units opened the same day), average completion of opened
  units (the one SQL rule, `READING_SQL.completion`, so it matches the profile and the read counts), likes, comments
  and follows of the post's author per 100 impressions (the same day: `like`, the reply mirror `reply`, follows made
  here in `interest_signal`), and **new-author exposure**: the share of units whose author the reader had never
  responded to before that day (no like, open, picture browse, save, comment or follow of that author, as far back
  as our data goes: reading events 90 days; likes, saves, comments and follows made here).
- **Sources** (`FEED_SOURCES` in src/domain/reading/reading.ts, one closed list; migration
  `20270107090000_reading_event_source`, a nullable `reading_event.source`): `hot`, `new`, `following`, `for-you`,
  `new-users` (home's tabs) and `community`, `topic`, `profile`, `videos` (a scoped feed), from `feedSourceOf(sort,
  scope)` in `PostFeed`; `profile` also for the Blog view and the Likes tab, `saved` and `recently-seen` for those
  pages, `search` (search results), `shorts` (the Shorts feed), `more-videos` (the watch page's list), `other` for
  anything else (the Not interested page, a card outside every list). Set once per list with `FeedSourceProvider`
  (src/components/reading/feed-source.tsx), read by `ImpressionMarker`; the server accepts any value and stores an
  unknown one as `other` (`toFeedSource`, `storedSourceOf`). Opens and reading need none. **Measurement only:** no
  ranking, profile, read-count or seen rule reads it. Rows from before the column print as `unknown`.
- **Comments** only for days the reply mirror still holds whole (`REPLY_RETENTION_DAYS`, 8); older days show "-".
  Likes per session and return rate (§11) are not derived: there are no sessions in events.
- **Aggregates only:** the query groups by day and source, no account leaves it; a line with fewer than
  `MEASUREMENT.minReaders` = 5 readers is printed without numbers (one or two readers' day would be their history).
  Nothing is logged but the number of lines. Every account counts here, counted reader or not.
- Also in the report since 2027-01-02: the For you report's "left out" line prints the not-interested count.

### Counted readers (built 2027-01-02 on `feature/feed-signals`, not yet approved)

Shared quality (Hot's likes, the anonymous read counts behind read quality and For you's discovery reader budget) is
what one account's actions say to everyone else, so a farm of fresh accounts could buy it. One definition decides who
counts, `COUNTED_READER` / `isCountedReader` in src/domain/feed/feed.ts, with one SQL twin `countedReaderSql`
(src/domain/feed/counted-reader.data.ts) over the same constants:

- **At least 7 days old when acting** (`minAccountAgeDays`): judged at the like's time, or at the reader's first
  event on the post, so a farm must age its accounts first and a real newcomer counts after a week. A week is Hot's
  window: an account made to push one post never counts while that post is ranked.
- **At or above the reputation floor** (`minReputation` = `CONTENT_FLOOR.minReputation`, 25; a spam filter only, as for
  authors): only community-flagged accounts fall below. In SQL the floor is turned into hivemind's raw value once
  (`minRawReputation`, user.ts: 25 ↔ raw ≥ −10⁹).
- **Not automated** (`automated_account`).
- **Missing data:** account ages and reputations are our `account_age` table, which only held authors. The
  `account-ages` and `reputations` streams now also cover whoever the rule judges: accounts that liked a post of
  the last 7 days (likes are open custom_json, so a liker may never visit us) or left a reading event in those 7
  days (`recentActorsSql`, account-age.data.ts; `like` by `(author, permlink)` from the window's posts and
  `reading_event (created_at)`), authors first, in the same batched reads (no per-request chain read, no new
  query shape on HafSQL: more names in the same `= ANY` lookups, a few hundred accounts). An account with **no age
  row is not counted** (fail closed: the age is the guard; a new reader's row arrives within a pass or two). A
  **reputation not read yet passes** (hivemind gives a new account 25, at the floor).
- **What does not change:** a non-counted account's like, read and impression still build its own profile and its own
  For you, its like still shows on the post and in the public like count, and it still counts in the measurement
  report. It only raises no post for others.
- **Cost:** two primary-key lookups per like or per (reader, post) inside the queries that already read them (Hot's
  candidate snapshot, the `read-stats` rebuild). No new table, index or migration.
- Not covered: repliers (Hot's replier terms keep the automated-replier rule); the like count on cards.

### Seeded from your own history (built 2027-01-02 on `feature/feed-signals`, not yet approved)

A reader with a Hive history should not start blank. Follows and joined communities were already read live, and the
reader's reblogs of others' posts were already +5 (`reblog`, made here or on any front-end). New: where the reader
writes, as weak topic signals (`PROFILE.seed` in interest-profile.ts, evidence kinds `ownPost` / `ownComment`):

- **Own root posts** (`content`, by author): +1 (`seed.weights.ownPost`) to the post's community and its tags
  (shared like every signal, at most `maxTagsPerPost`). Posting in a community says what the writer cares about, not
  their taste in others' posts: a third of a like.
- **Own comments** (`reply`, the newest first): +0.5 (`seed.weights.ownComment`) to the community and tags of the
  post commented on. Replies in the reader's own threads and under snap containers are left out. The reply mirror
  keeps 8 days (`REPLY_RETENTION_DAYS`), so this covers about the last week; a comment made here is already the +3
  `comment` signal on its post.
- **Never an author affinity**: not for the reader themself, not for the author they answered. No words either
  (terms stay for posts the reader responded to).
- **Bounded**: all seeding together adds at most `seed.maxPerKey` = 6 (two likes) to one community or tag, so a daily
  poster in one community does not drown every like; it counts as at most `seed.maxSignals` = 5 of the 15 signals
  toward confidence, so one's own output never makes a profile look fully known; at most `seed.maxRows` = 200 of each
  are read per rebuild. It decays like everything else (30-day half-life, 180-day lookback).
- **Cost**: one more query in the profile rebuild (UNION ALL of two bounded index scans): `content (author,
  created_at)` and a new index `reply (author, created_at desc)` (migration `20270106090000_reply_author`). No HafSQL
  read at all: posts older than the mirror's window and comments older than 8 days are not seeded.
- Not built: own snaps (snap communities) as seeds; a one-off HafSQL backfill of an older posting history.

### Minimum expected reading time (built 2027-01-02 on `feature/feed-signals`, not yet approved)

Completion was dwell ÷ (words ÷ 230 wpm + 4 s per image). For a very short post that is a few seconds: a 20-word post
expected 5 s, so the bounce time itself (5 s) was a complete read, worth 3 profile points and the best possible read
quality for the post. Now the expected time has a floor, `READING.minExpectedMs` = **15 s** (interest-profile.ts,
`completionBaseMs`):

- 15 s is three bounce times: a real look at a short post, a snap, or a few photos (about four pictures at 4 s), and
  about 58 words at 230 wpm, so only posts shorter than that change. On a 20-word post, 5 s now earns 1 point
  (completion 0.33), 9 s 2 points, 13.5 s 3. Longer (20 s or more) would make a reader who reads a short poem twice
  look like a skimmer.
- **One rule in both places.** The profile (`readingCompletion` over `completionBaseMs`) and the anonymous read counts
  (`post_read_stats`, the `read-stats` stream) use the same constants; the SQL is written once, `READING_SQL.completion`
  in src/domain/reading/reading-columns.data.ts (dwell capped at `READING.maxDwellMs`, over max(floor, expected),
  capped at 1, NULL for a post with no length), and the measurement report uses it too.
- The composer's "n min read" keeps the plain estimate (`expectedReadingMs`, no floor).
- Bias not addressed: completion still favours fast readers; a per-length-cohort normalisation is not built.

### Slower confidence ramp (built 2027-01-02 on `feature/feed-signals`, not yet approved)

Before, `confidence = min(1, signals ÷ 5)`: five likes on one author made For you fully personal, so that author's
quiet posts outranked the site. Now (`confidenceOf` in for-you.ts):

```
confidence = min(1, signals ÷ FOR_YOU.fullConfidenceSignals (15), breadth ÷ FOR_YOU.fullConfidenceBreadth (4))
breadth    = distinct authors with a positive affinity (liked, saved, read, commented, reblogged, or followed)
             + communities joined                                    (`breadthOf`; set by `withRelations`)
```

- **Both must be met**, and below either the profile still bends Hot proportionally (every For-you factor scales by
  confidence as before). Five likes on one author → min(0.33, 0.25) = 0.25; fifteen likes on one author → 0.25;
  fifteen signals over four authors → 1; three joins and nothing else → min(0.2, 0.75) = 0.2 (was 0.6).
- **Why 15:** a few sessions of likes, saves, reads and follows, instead of one afternoon. **Why 4 and authors plus
  communities:** one author (or one author and their community) is a favourite, not a taste; a new reader who follows
  two people and joins two communities is already broad enough. Joins count because a joined community is a topic
  choice with no author.
- **Signals, not weights:** `signals` is the count of positive pieces of evidence (and follows and joins); a "Not
  interested" mark never changes it. Breadth counts positive author affinities, so a mark that takes an author to zero
  takes them out of breadth too: the reader said they are not interested in that author.
- A stored profile has no breadth field (no migration): the feed counts its authors map, and `withRelations` (every
  request) sets it with follows and joins.
- Cold and off are unchanged (confidence 0 = Hot). The fixtures of the ranking tests state a broad reader
  (`breadth: 6`) where they mean full confidence.

### Not interested (built 2027-01-02 on `feature/feed-signals`, not yet approved)

An explicit "not this" (RECOMMENDER §2 planned it), worth more than anything inferred from ignored impressions.

- **Where:** the last item of a post's More menu (`ActionBar` `notInterested`, wired by `PostActions`, so feed cards,
  the post page and the watch page), a checkable item; logged in only, never on one's own post. More stays in the row
  at every width while it is offered. Marking toasts "Hidden. You will see fewer posts like this." with **Undo**.
- **Stored:** `not_interested` (account, author, permlink, created_at; migration `20270105090000_not_interested`,
  additive), our database only, never on the chain, never shown to anyone else, nothing logged. Server Action
  `markNotInterested` (origin, session, rate limit `notInterested` 60/min), state through the viewer batch
  (`notInterested: [targets]`), the flag store's `notInterested` kind in the browser (`useNotInterested`,
  src/components/post/not-interested.tsx). src/domain/not-interested/.
- **Hidden at once, and stays hidden:** every feed wraps its cards in `HiddenWhenNotInterested`; the card disappears
  on the press, and on any later page load once the viewer batch says it is marked (Hot, New, Following, For you,
  New users, a community, a topic, Videos). For you also leaves it out on the server (`ForYouExclusion`
  "not-interested", read by `not_interested (account, created_at)` over the candidate window up to the list's clock),
  with personalisation on or off: it is a choice, like a save, not reading history.
- **In the profile:** −5 (`PROFILE.weights.notInterested`) on the post's author, community, tags (split as any signal)
  and stored words (their share subtracted from words the profile already knows; it adds none), decayed with the
  30-day half-life, read back 180 days like every signal. It is neither a response nor an ignored impression, and it
  never changes `signals`, so the profile's confidence does not move. A key left at zero or below is not stored (only
  positive affinities are), so a marked author with no likes simply has no author affinity; one mark against a liked
  author (three likes = 9) leaves them at 4.
- **Undo:** the toast's Undo, the menu item (untick), or the **Not interested page** (`/not-interested`, linked from
  Settings → Content; the same private-list frame as Saved, `PersonalPostsPage` + `PersonalPostList` with
  `showNotInterested`, paged by the shared marked-list keyset `src/domain/post/marked-posts(.data).ts`). Undo deletes
  the row and marks the profile for a rebuild (within one light pass).
- **Deleted** with the reading history (Settings → Privacy → Clear), which is the account-data deletion path we have.
  The privacy notice says so (three languages).
- **Not built:** a reason ("not this author" / "not this topic"); hiding snaps or comments.

### Recently seen (built 2027-01-01 on `feature/for-you-fresh`, not yet approved)

`/recently-seen` (account menu): the posts that were on the reader's screen in the last 7 days
(`RECENTLY_SEEN.days`), newest sighting first, each post once, paged 20 at a time with the shared list
(`PersonalPostList`, the same frame as Saved, `PersonalPostsPage`). From the reader's own impressions only
(`src/domain/reading/recently-seen(.data|.actions).ts`): grouped per post by `reading_event (account, created_at)`,
keyset on (last sighting, author, permlink) bounded by the list's clock, only the page's rows matched to the mirror
(1.7 ms on the synthetic data above, against 5 ms when every sighting was joined first), cards by id with the feeds'
public rule (a post no longer public is left out). Private, per user, uncached, noindex and not crawled; with
personalisation off it lists nothing and links to Settings → Privacy; "Clear my reading history" empties it.

### Network (built 2026-12-25 on `feature/for-you-network`, not yet approved)

The owner: "users that are followed by people I follow". A second-degree follow signal: an author the reader does
not follow, followed by several accounts the reader follows, gets a lift, most visibly for their quiet posts.

**Where it is computed: a separate full-pass ingest stream, `network`** (`src/domain/interest-profile/network.ts`,
pure; `network.data.ts`, the stream), not the profile rebuild. The rebuild runs in the light pass every 30 s and reads
only our database; adding HafSQL to it would put the public node on its critical path. The stream refreshes each
active reader (built profile, a change in the last 30 days, personalisation on) at most once a day, 10 readers a pass
at most, never-refreshed readers first; a follow or unfollow (the `follow` interest signal) marks the reader due
again. Request time reads only the stored row: no HafSQL. Docs: INGEST.md §14.

**The read** (four small indexed HafSQL queries per reader, 10 s timeout each, no retry):
1. the reader's follows, newest first (`hafsql.follows` by `follower_name`, joined to
   `hivemind_app.hive_accounts_info_view` for each one's own `following` count);
2. the aggregate: among the authors of the window's public posts in our mirror (automated accounts left out, about
   2,060 names), those followed by at least 3 of the reader's *voting* follows — the 500 most recent follows, minus
   accounts that follow more than 2,000 (follow-everyone hubs say nothing about taste). Plan: one index-only scan of
   hivemind's `follows_pkey` (follower, following) per voting follow (≈ 240–310 rows each), hash-joined to the
   authors' ids (`hive_accounts_ux1`), group by, `HAVING`; 500 rows at most by overlap;
3. those authors' follower counts (`hive_accounts_info_view` by name; never `count(*)`, HAFSQL_NOTES);
4. the reader's mutes (`hafsql.mutes` by muter).
Followed and muted accounts and the reader are dropped in memory (a `NOT EXISTS` per candidate in SQL measured 5–13×
slower: for an account muting hundreds it ran 217,000 index probes).

Measured 2026-12-25 on the public node: the aggregate executes in 48–57 ms on the server for `mengao` (310 follows,
295 voting), `gtg` (850, 494 of the newest 500 voting) and `acidyo` (1,724, 493 voting); 460–900 ms of wall time
with the 2,061-name parameter and the network. The follows read 220–660 ms, follower counts ~200 ms. About 1.2–2 s
per reader in all; 10 readers a pass is at most ~20 s of mostly waiting, on one pooled connection at a time.
Without the cap of 500 voting follows `acidyo` reads 989 voters (aggregate 680 ms wall, the same ranking at the top).
A failed or timed-out read leaves the stored network as it was (empty the first time) and is retried a day later.

**Normalising against popularity:** strength = overlap ÷ √(voting follows × max(200, author's followers)), the
cosine of the reader's follows and the author's followers, then ÷ the strongest, so 0–1; the 100 strongest kept.
Raw overlap would rank the accounts everyone follows (for `mengao`: steevc 88 of 7,364 followers, tarazkp 86 of
9,305, qurator 63 of 12,386); the cosine ranks behiver (47 of 929), crypt0gnome (23 of 226), cryptoreforma (27 of
360), thelogicaldude (45 of 1,051). The floor of 200 followers keeps three overlaps on a 60-follower account from
topping the list. Automated accounts never enter (left out of the names asked about); the reputation floor applies
at request time as for every author.

**Scoring:** `FOR_YOU.networkWeight` 0.6 × network_match in interest, only for an author the reader does not follow.
Below a follow (author affinity 1 from the follow's points plus 0.5), in the range of a liked author's affinity.
Network match counts as a match for discovery (≥ 0.3), so a network author's quiet, substantive post can take a
discovery slot and its boost (one per author per day, as for everyone); never exploration. The per-author fade, the
per-author cap and the reputation floor apply unchanged. Source `network` when that is the strongest reason and the
post is neither followed nor discoverable. **No new slot share:** the report shows the weight surfaces them.

**Stored** in `interest_profile.network` (`{ authors: { name: strength }, overlap: { name: n }, used }`) with
`network_at`; written only by the stream (the rebuild never touches it), deleted with the row (Clear history),
emptied by the stream for accounts with personalisation off (and never used then: For you is Hot). Derived from
public follow data; the privacy notice says so.

**Report** (`pnpm feed:report --for-you`): per row `net <strength> (<n> in common)`; the summary has network rows in
the top N, network candidates and how many are discoverable, and the strongest network authors with their overlaps.
`--account <name> --live-network` reads the network from HafSQL now instead of the stored one. Measured
2026-12-25, read-only (the migration not applied, so the network was read live): `mengao` (consented): 100
network authors from 295 voting follows; 390 candidates by them, 168 discoverable; 17 of the top 40 by network
authors (14 in discovery positions, 3 tagged `network`), 12 rows new to the top 40, the followed share unchanged
(10). At weight 0.4: 8 new; at 0.3: 5. The fixture (a synthetic network of six names, mostly off its topics): 14
candidates, 5 discoverable, none in the top 40: its topic profile is strong and the network authors post elsewhere,
the intended outcome for a weak second-degree signal. Dial: `FOR_YOU.networkWeight`.

### Videos and Shorts (built 2026-12-24 on `feature/videos-section`, not yet approved)

**Videos view** (`/videos`): the posts feed with the scope `{ kind: "videos", source }` (`PostScope`,
`scopeFilter`): public posts whose `content.video_embed` is a video we play (`leadVideoOf`; 3Speak, YouTube and
files on the allow-listed hosts), or only 3Speak's (`source=3speak`, `threeSpeakUrlPattern()`). Hot and New, Hot's
rules unchanged except **no per-community cap** (`capsCommunities`): a third of video posts are in 3Speak's own
community. Mirror, 7 days to 2026-12-24: 3Speak 47 posts a day, YouTube 21, files 0.6; everything else 1 067.

**Shorts view** (`/videos/shorts`): which shorts exist comes from 3Speak's public read API; everything we rank by
comes from our mirror.

- **Candidates:** `GET /shortssorted?chrono=1&nsfw=false&page=N&limit=100` (newest first; never 3Speak's default
  order, which weighs rewards), the last 7 days (`SHORT_CANDIDATES`): about 25 shorts a day, so 2 pages, at most 3.
  A short has two identities: its **asset** `owner/permlink` (what the player plays) and its **Hive post**,
  `embed_url` = `@author/hivePermlink` (`hivePostOf`, `shortKeyOf`); the two differ in permlink, and a short with
  no Hive post yet is left out. The keys are joined to our mirror by the Hive post: 96 of 100 shorts are snaps
  (replies in the snap containers, already mirrored), 2 are root posts, so one short is one mirror row, never a
  copy. The join applies `IS_PUBLIC_POST` for root posts and `IS_PUBLIC_SNAP` for snaps, and gives Hot's inputs.
- **Score** (`src/domain/feed/shorts.ts`): For you's formula over those candidates, with Shorts' own freshness:

  ```
  score     = interest × hot × seen                       (For you, above)
  hot       = quality × penalty × freshness               (Hot: our likes ×3, engaged repliers ×3, one-liners,
                                                            series/templated 0.5, automated author 0.3, chat 0.6)
  freshness = 0.5 ^ (age_hours ÷ 24)                       SHORTS.halfLifeHours (posts: 36)
  ```

  No payout, no Hive votes, no 3Speak views. Logged out: interest = 1 and nothing seen (plain Hot). Logged in: the
  interest profile with follows and joins, the reading history (`viewerFacts`, shared with For you), own shorts,
  mutes and followed mute lists left out, a short watched (any dwell) left out, one shown 3 times without being
  watched left out. Exploration every 8th slot, as For you. Caps: 2 per author in any 20, no community cap.
- **Signals:** each slide reports an impression (`ImpressionMarker`, as a card) and the time it plays while the
  tab is visible as `dwell` (`WatchTracker`); no new event kind, no schema change. A dwell marks the short opened
  (`seenStats`), and the profile reads it as reading time.
- **Caching:** the 3Speak keys are cached per process for 3 minutes (`'use cache'`, revalidated in the
  background, expire 10 min; the gateway never caches); while 3Speak fails, the last keys read in the process are
  used and the view says so (degraded); with none, "3Speak is not responding". The gateway has a circuit breaker
  (2 failures, 60 s), an 8 s timeout, a generic User-Agent and never sends a user. The mirror join is cached like
  Hot (30 s). Logged-out pages are cached per cursor; logged-in pages are ranked per request and never cached.
  Not an ingest stream: the list is small (about 175 keys), public, and needed only by this view; an ingest
  stream would add a table and a cursor for no gain in freshness.
- **Measured** (2026-12-24 21:35 UTC, `pnpm feed:report --shorts`): 194 shorts listed for 7 days (two GETs of
  100 in parallel, 1.4 s and 1.7 s), 193 in our mirror (join 0.6 s over the SSH tunnel); a cold `/videos/shorts`
  took 2.2 s, cached ones under 0.1 s to first byte.

### Cross-posts (built 2026-12-25 on `feature/cross-post`, not yet approved)

A cross-post is a new root post in another community that points at an original (`src/domain/cross-post`,
the convention in `src/config/cross-post.ts`). Its payout is declined and its body is a one-line stub, so
counting it as a post would show the same content twice and rank a stub. The rule, conservative:

- **Where it appears:** only where its community or its author is the point: the target community's Hot and
  New, the author's profile (Posts and Blog), and Following (entries of followed accounts). Everywhere else it
  is left out by SQL: home Hot and New (so For you, which ranks Hot's candidates, too), New users, topics,
  Videos, search, the topic directory and the sitemap. The one place this is written is `NOT_CROSS_POST` in
  `post.data.ts`, ANDed by `scopeFilter` for every scope but `community` and `author`, and by the
  New users, topic directory and sitemap queries.
- **What it shows:** the ORIGINAL's card (title, excerpt, image or video, counts, link), with a "Cross-posted
  by @x to <community>" line (`withCrossPostOriginals`, one mirror query plus one keyed HafSQL read for
  originals older than the mirror). The card keeps the cross-post's id (list key, feed cursor). A cross-post
  whose original is missing, deleted, hidden by our public rules or itself a cross-post is left out; so is one
  whose original is already on the page (one card per post).
- **What the card's actions act on:** the original. Likes, votes, comments, reblog, save and share all name the
  original: the cross-post declines its payout, so a vote on it pays nothing, and its thread is not where the
  discussion is. The cross-post's own page (`/@x/p-hive-NNN`) is the original's page (body, comments,
  canonical URL) with the same line.
- **Ranking inputs:** a cross-post is a Hot candidate only in its target community's feed; its score is its
  own (few votes, a stub body), and the per-author cap counts the cross-poster. The original is never boosted
  by being cross-posted. No interest signal is recorded for cross-posting (it is not a reading signal).
