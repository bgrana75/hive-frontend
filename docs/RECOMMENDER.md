# Recommender — signals, scoring and feed rules

> **Status: DRAFT for the owner to react to (2026-12-19). Nothing here is built.** Every number is a starting
> value to tune, and each open choice is listed in §9.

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
| Save / bookmark | our DB | +4 | Strongest intent. |
| Comment on the post | chain | +3 | Bot accounts excluded. |
| Reblog | chain | +2 | |
| Tip | chain | +4 | Deliberate, unlike a vote trail. |
| Follow author | chain | author affinity +5 | Feeds the author term, not topics. |
| Subscribe to community | chain | community affinity +5 | |
| Shown but not opened | our events | −0.2 | Capped, so scrolling past is a weak signal only. |
| "Not interested" | our DB | −5, and hides the post | |
| Mute author / community | chain + our DB | removed from candidates | A filter, not a score. |

Not used: Hive votes, payout, reputation, stake.

## 3. Reading time

- The client reports time on a post only while the tab is visible and the post is on screen, capped at 10 minutes.
- **Completion** = dwell ÷ expected reading time (words ÷ 230 wpm, plus 4 s per image), capped at 1.
- Under 5 seconds counts as a bounce (no signal). Completion 0.3 → +1, 0.6 → +2, 0.9 → +3.
- Events are batched and sent with `sendBeacon`, so nothing is lost when the tab closes.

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
  account on first login. Until there are about five signals, the feed is the popular feed (§7).
- **New login with Hive history:** seed the profile from non-financial on-chain history: community
  subscriptions, follows, communities and tags the user posts and comments in, reblogs.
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

## 9. Open choices for the owner

1. **Are likes public by name?** On-chain means anyone can see who liked what. The alternative is an on-chain
   count with a private per-user record, which other apps could not reuse. (Draft assumes public.)
2. **Does an unlike remove the signal entirely**, or leave a small trace? (Draft: removes it.)
3. **Exploration rate**: 1 in 8 is a guess. Higher means more discovery and more misses.
4. **Should the 7-day candidate window be longer?** Tips work on old posts, so resurfacing older evergreen posts
   is possible. (Draft: 7 days for v1, older posts only through search and profiles.)
5. **Does a tip count as a signal?** It is money, but deliberate and not reward-seeking. (Draft: yes.)

## 10. Versions

- **v1 (this document):** tag, community and author affinities with the rules above.
- **v2:** "people who liked what you liked" (collaborative filtering on likes and reads).
- **v3:** text embeddings (pgvector) for topic matching beyond tags, and for near-duplicate detection.

## 11. How we will know it works

Tracked from day one, per feed: open rate (opened ÷ shown), average completion, likes per session, and return
rate. A change to weights or rules is kept only if these improve against the previous version.
