# UI design

> **Status: in progress. Nothing here is approved for building yet** except the decisions listed below.
> Mock-ups are reviewed with the owner on a design canvas; this file records what was agreed.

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
- Open: mobile layout, visual language (colours, type), post composer, profile, wallet, notifications, topic page.

## Findings that shape the design (measured 2026-12-19, last 7 days of root posts)

- 33% of posts have no replies and the median is 1, so cards must not make an empty comment count prominent.
- 79% of posts have an image; almost all are long text (median 2,400 characters): cards show an excerpt and image.
- 28% of posts are in no community (see topic pages above).
- App-generated posts (Actifit alone is 8% of posts) and curation-bot comments need collapsing or filtering.
- After the 7-day payout a vote earns nothing: the Vote action is replaced by the final payout amount.
