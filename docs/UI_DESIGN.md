# UI design

> **Status: in progress. Nothing here is approved for building yet** except the decisions listed below.
> Mock-ups are reviewed with the owner on a design canvas; this file records what was agreed.

## Decisions so far (owner, 2026-12-19)

- **Posts section follows Reddit's current card layout** as closely as Hive data allows: left navigation,
  centre feed of cards, right sidebar with community information.
- **Two separate actions on every post and comment:**
  - **Like** — an up arrow with a count. Up-only (no down arrow), free and unlimited. This is the interest signal.
  - **Vote** — the Hive stake-weighted (financial) vote, shown with the payout amount. Visually distinct from Like.
- **Posts that are not in a community get topic pages** built from tags, so they still have a subreddit-like home.
- Open: Snaps section, mobile layout, visual language (colours, type), post composer, profile, wallet, notifications.

## Findings that shape the design (measured 2026-12-19, last 7 days of root posts)

- 33% of posts have no replies and the median is 1, so cards must not make an empty comment count prominent.
- 79% of posts have an image; almost all are long text (median 2,400 characters): cards show an excerpt and image.
- 28% of posts are in no community (see topic pages above).
- App-generated posts (Actifit alone is 8% of posts) and curation-bot comments need collapsing or filtering.
- After the 7-day payout a vote earns nothing: the Vote action is replaced by the final payout amount.
