# Ingest — mirroring Hive into our database

> **Status: built 2026-12-19 (feature/ingest); light pass, reply mirror, moderation and feed-quality streams
> added 2026-12-20 (feature/feed-quality).** Runs as `pnpm ingest` (full pass) and `pnpm ingest:light` (light
> pass), one pass then exit, each on its own systemd timer (§1). Hive API fallback when HafSQL is down or far
> behind added 2026-12-23 (feature/ingest-fallback, §9).

The feed never reads the public HafSQL node at request time (CLAUDE.md §6). This job copies what the feed needs into
our PostgreSQL: recent posts and snaps, replies (without bodies), communities, likes, and the moderation
and quality facts the feed filters and ranks by.

## 1. How it runs

`pnpm ingest` runs `src/jobs/ingest.ts` in plain Node, outside Next.js:

```
node --conditions=react-server --env-file-if-exists=.env --import tsx src/jobs/ingest.ts
```

- **tsx** runs the TypeScript directly and resolves the `@/` alias from `tsconfig.json`, so the job imports the same
  gateways and data access layer as the app. Nothing is duplicated or compiled separately.
- **`--conditions=react-server`** makes `import "server-only"` resolve to that package's empty build, as it does in
  Next.js server code. Without it the import throws outside Next.
- **`--env-file-if-exists=.env`**: Node loads `.env` itself; `src/config/env.ts` still parses it once. Node 22.9 or
  later.
- Exit code 1 when any stream failed. Each stream is independent: one failing does not stop the others.

### Two modes, one stream list

`STREAMS` in `src/jobs/ingest.ts` is the only list; each stream is marked `light` or not.

| Mode | Command | Runs | Recommended interval |
|---|---|---|---|
| Full | `pnpm ingest` | every stream | every 5 minutes |
| Light | `pnpm ingest:light` (= `src/jobs/ingest.ts --light`) | `content`, `moderation`, `account-ages`, `likes`, `reblogs`, `series`, `profiles`, `account-creation`, `video-bridge` | every 30 seconds |

The light set is what a new post or like needs to reach the feed **already flagged**: the content mapper
derives the excerpt and title fingerprint, `moderation` checks the new rows against hivemind, and `series`
counts the new post's repeats, so a new post never shows before its filter and penalties are known. Reply
stats, bot detection, payouts and edits move slowly and stay in the full pass.

Systemd (written by the main session at deploy; not in this repo): two `Type=oneshot` services, each with
its own timer, e.g. `OnBootSec=1min` + `OnUnitActiveSec=30s` running `pnpm ingest:light`, and
`OnUnitActiveSec=5min` running `pnpm ingest`, both with the app directory as working directory. A oneshot
service never starts twice at once, so each mode never overlaps itself; the two modes may overlap each
other, which is safe (§3).

Measured end to end (2026-12-20, dev machine through the tunnel): a light pass takes 3.3–6 s; a new post is
in the mirror at most ~35 s after its block reaches HafSQL, and in the feed within the cache lifetime after
that (New 15 s, Hot 30 s; `src/domain/post/post.data.ts`).

**HafSQL load of the light pass:** 3 queries when nothing is new (content page, likes page: ~0.5 s each on
the node; reblogs page, ~0.24 s), 5 when something is (plus the moderation state lookup and the author lookup, ~0.5 s each). At
one pass per 30 s that is 4–8 queries a minute, all by primary or unique index. The full pass is ~25 queries
every 5 minutes (refresh 21, others 1 each), as before.

Why a script and not a route handler hit by a timer: a pass can take minutes (the first one about two), which does
not fit a request; a script needs no secret to protect an endpoint, no running web server, and fails visibly through
its exit code. The scheduler (systemd timer, later) must not start a pass while one is running (a `oneshot` service
does not overlap); if two ever do, the cursor check below rolls the later one back rather than writing twice.

Migrations: `pnpm db:migrate` (`prisma migrate deploy`) applies `prisma/migrations`. Write a new one with
`pnpm exec prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script -o
prisma/migrations/<timestamp>_<name>/migration.sql` against a database that has every earlier migration applied
(an empty diff means the database matches the schema). `migrate dev` and `--from-migrations` need a shadow
database, which the server role may not be allowed to create.

## 2. Streams

Run in this order on every pass. Code lives with its entity, in `*.data.ts` files (CLAUDE.md §4).

| Stream | Light | Source | Cursor | Code |
|---|---|---|---|---|
| `communities` | | `hivemind_app.hive_communities`, all rows, paged by id | last id of a sync in progress, null between syncs | `community.data.ts` `syncCommunities` |
| `content` | ✓ | `hafsql.comments_table`: root posts and snaps, paged by id | last comments_table id stored | `content.data.ts` `ingestContent` |
| `moderation` | ✓ | hivemind, for mirrored rows with `moderation IS NULL` (new ones) | none | `content.data.ts` `moderateNewContent` |
| `account-ages` | ✓ | `hivemind_app.hive_accounts` by name (`created_at`); chain passes: `condenser_api.get_accounts` (`created`) | none (authors of mirrored content without an `account_age` row, then, since 2027-01-02, accounts that liked a post of the last 7 days or left a reading event in them (`recentActorsSql`), for the counted-reader rule, docs/RECOMMENDER.md "Counted readers") | `user/account-age.data.ts` `ingestAccountAges` / `ingestAccountAgesFromChain` |
| `replies` | | `hafsql.comments_table`: replies (not posts, not snaps), paged by id; bodies become a fingerprint and a word count | last comments_table id stored | `comment.data.ts` `ingestReplies` |
| `automated` | | our `reply` table | none (rewritten every pass) | `comment.data.ts` `detectAutomatedAccounts` |
| `likes` | ✓ | `hafsql.operation_custom_json_view`, `custom_id = 'like'`, paged by op id | last operation id (text: beyond JS safe integers) | `like.data.ts` `ingestLikes` |
| `reblogs` | ✓ | `hafsql.operation_custom_json_view`, `custom_id` `follow` or `reblog` with `"reblog"` in the json, paged by op id (§7c) | last operation id | `reblog/reblog.data.ts` `ingestReblogs` |
| `refresh` | | `hafsql.comments_table` + hivemind for every mirrored item younger than `REFRESH_WINDOW_HOURS`; our `reply` table | none (a full pass) | `content.data.ts` `refreshContent` |
| `derived` | | our `content` table (stored bodies and titles) | none (rows with a NULL derived column) | `content.data.ts` `backfillDerived` |
| `snap-communities` | | `hafsql.comments_table` by key (snaps whose `snap_community` is NULL) | none (rows with a NULL column) | `content.data.ts` `backfillSnapCommunities` |
| `languages` | | our `content` table (stored titles and bodies) | none (rows with a NULL `language`; at most 10,000 a pass) | `content.data.ts` `backfillLanguages` |
| `video-embeds` | | our `content` table (stored bodies) | none (rows with a NULL `video_embed`; at most 10,000 a pass) | `content.data.ts` `backfillVideoEmbeds` |
| `series` | ✓ | our `content` table | none (one UPDATE) | `content.data.ts` `computeSeries` |
| `reputations` | | `hivemind_app.hive_accounts_view` by name (`reputation`); chain passes: `condenser_api.get_accounts` (`reputation`) | none (authors of the last 7 days' posts, and accounts that liked a post of the last 7 days or left a reading event in them, whose `account_age.reputation_at` is missing or over 24 h old, at most 2,000) | `user/author-reputation.data.ts` `ingestAuthorReputations` / `…FromChain` |
| `terms` | | our `content.search_vector` | time of the last word recount (daily) | `interest-profile/terms.data.ts` `computeTerms` (§13) |
| `read-stats` | | our `reading_event` (7 days), aggregated | none (rebuilt whole) | `feed/read-stats.data.ts` `rebuildReadStats` (§13) |
| `network` | | `hafsql.follows`, `hafsql.mutes`, `hivemind_app.hive_accounts_info_view` per reader (4 indexed queries); our `interest_profile`, `content`, `automated_account` | `interest_profile.network_at` per reader (daily) | `interest-profile/network.data.ts` `refreshNetworks` (§14); skipped on chain passes |
| `profiles` | ✓ | our `like` (new since the cursor), `bookmark`, `interest_signal`, `reading_event` | the likes stream's cursor it last saw | `interest-profile.data.ts` `rebuildInterestProfiles` |
| `retention` | | our `content` (older than `RETENTION_DAYS`), `signing_audit` (older than 90 days, `SIGNING_AUDIT_RETENTION_DAYS`), `image_upload_audit` (older than 90 days, `IMAGE_UPLOAD_AUDIT_RETENTION_DAYS`), `pending_action` (expired), `reading_event` (older than 90 days, `READING_EVENT_RETENTION_DAYS`), `reblog` (older than 180 days, `REBLOG_RETENTION_DAYS`) | none | `ingest/retention.data.ts` `pruneRetention` |
| `account-creation` | ✓ | our `account_creation_request`, `custody_key`; Hive API (`get_accounts`, broadcast via the creator gateway) | none (the queue itself) | `account-creation/account-creation.data.ts` `processCreationQueue`: one requested account at a time, only when `ACCOUNT_CREATION_ENABLED` and the creator are ready, else skipped (docs/AUTH.md §10) |
| `video-bridge` | ✓ | our `video_upload` rows due for the bridge; the post by key from the Hive bridge API (`readBridgePost`); 3Speak's embed API | none (`next_attempt_at` per row) | `media/video-upload.data.ts` `linkPublishedVideos` (AUTH.md §9 "Video uploads"; skipped without `THREESPEAK_API_KEY`) |

(`excerpts`, the earlier name of `derived`, may still have a row in `ingest_state`; nothing reads it.)

- **Communities** are re-synced at most every `COMMUNITY_SYNC_INTERVAL_HOURS` (6). There are about 4,300.
- **Content**: root posts (except the containers' own posts) and snaps (top-level replies to a `SNAP_CONTAINERS`
  account), not deleted. The first run starts `BACKFILL_DAYS` (7) back. `content.images` (`contentImages`, at
  most 10) is the cover first, then the body's pictures in body order: the cover is the first http(s) entry of
  json_metadata `image` (or InLeo's `images`), the picture the author chose (rule since 2026-12-29; before, the
  whole metadata list in its own order). The first entry is the same under both rules, so card pictures did not
  change; rows mapped before keep the older order of the rest until they are edited (the refresh re-reads an edited
  row) or leave the mirror, which only affects the order of a card gallery's later pictures. No backfill.
- **Likes** follow `docs/LIKES_SPEC.md` §3 exactly: `parseLikeOperation` (rules 1, 2, 4, 5), target existence and
  ordering in `planLikeChanges` (rule 3, latest operation wins, repeats change nothing). The target check reads
  `hafsql.comments_table` (posts, snaps and replies can all be liked). `like_count` is kept in the same transaction.
- **Pending likes** (`pending_like`, written by the app when a user's wallet has broadcast a like) never change
  `like` or `like_count`: they only colour the liker's own heart until ingest sees the operation. In the same
  transaction as each likes page, a pending row is deleted when an operation of the same account and target
  settles it (`pendingSettledBy` in `like.ts`: the same action within 2 minutes of skew, or the opposite action
  clearly later). Each likes pass then deletes pending rows past their 15-minute expiry
  (`details.pendingExpired`). A like that never reaches the chain thus disappears from the user's view after
  15 minutes at most, and an indexed like is never counted twice.
- **Moderation** (light): rows not checked yet get `content.moderation` (MODERATION bits, docs/HAFSQL_NOTES.md §11)
  from the same state query the refresh uses plus one author lookup. Hivemind trails the chain by a few blocks; a
  post it has not indexed yet gets its author's standing now and its post flags at the next refresh.
- **Replies**: every reply (not a post, not a snap) is stored as keys, `fingerprint` (`replyFingerprint`: the first
  60 characters of the body's template skeleton) and `word_count` (`wordCount`); the body is not kept. Pruned after
  `REPLY_RETENTION_DAYS` (8). The first run, or a run after the stream stood still for longer than the retention,
  starts `BACKFILL_DAYS` back. Edits and deletions of replies are not followed (≈0.2 % of replies are deleted).
- **Automated**: recomputes `automated_account` from the reply mirror (§6), plus `AUTOMATED_ACCOUNT_OVERRIDES`.
- **Refresh** re-reads, for content younger than 7.5 days: the deleted flag, payout, reply counts, moderation, and the
  whole row of anything edited since we stored it (`last_edited` newer than ours). Reply counts (HafSQL): posts count
  every non-deleted reply in the thread; snaps count direct replies (a snap's root is the container). Human reply
  stats (our `reply` table, `humanReplyStats`): `human_repliers` (distinct, not the author, not an automated
  account), `engaged_repliers` (of those, with a reply of at least `SUBSTANTIVE_REPLY_WORDS` words), `human_replies`
  and `one_liner_replies`. The legacy `human_replier_count` is no longer written (the feed reads it only for rows
  the current refresh has not reached yet).
- **Derived**: the content mapper stores `excerpt` (`excerptOf`) and `title_fingerprint` (`titleFingerprint`, `""`
  when the title gives none) with every row it writes. This stream derives them for rows that lack one, from the
  body and title we already store, with no HafSQL query: rows from before a column existed and, after a rule
  change, every row (the migration that changes the rule sets the column to NULL). A no-op otherwise.
- **Series**: one UPDATE over posts of the refresh window: `series_count` (same author, same title fingerprint, in
  the `SERIES.windowDays` ending at the post, itself included) and `template_count` (same for the body fingerprint;
  bodies under `TEMPLATE.minWords` words count 1). Only changed rows are written. 0.3 s.
- **Profiles** (light, For you, docs/RECOMMENDER.md §12): marks `interest_profile.dirty_at` for every account with a
  like the likes stream indexed since this stream's cursor (the likes cursor it last saw; its first run only takes
  that cursor), then rebuilds up to `PROFILE_REBUILDS_PER_PASS` (50) profiles that are dirty or older than
  `PROFILE_MAX_AGE_HOURS` (24), each from its likes, saves, comments and reading events of the last 180 days. Only
  accounts that already have a profile row are rebuilt (a row is created on the first For-you request). No HafSQL
  query. Not measured: the tables are not on the live database yet.
- **Retention** deletes content older than `RETENTION_DAYS` (30) and raw reading events (impressions, opens,
  dwell) older than 90 days. Lists that go on past that window read the chain by key at request time, one page
  per Load more (an author's posts and snaps, a community's and a topic's New: `archivePage`,
  docs/HAFSQL_NOTES.md §13, §18); the mirror is never backfilled for them; the interest profiles built from them are kept. Likes are kept: a like never expires.
  Signing and image upload audit rows go after 90 days, expired pending actions at once. Each part runs on its own:
  when one fails (say a table not migrated yet), the others still delete and the run is recorded, then the stream
  fails naming the part (`retention: failed after …ms: retention part(s) failed (the others ran): reading events: …`).

Every stream above reads HafSQL (or only our own database). When HafSQL cannot serve, the pass runs on the
chain instead: each stream's chain alternative is in §9.

All ingest constants are in `src/domain/ingest/ingest.ts` (the fallback's in `ingest-source.ts`); the container and shared mute lists in
`src/domain/content/content.ts`; every feed threshold (bot detector, series, penalties, caps) in
`src/domain/feed/feed.ts`.

## 3. Guarantees

- **Resumable.** A page of rows and its cursor are written in one transaction (`commitPage`). Killing a pass loses
  at most the page in flight, which the next pass reads again.
- **Idempotent.** Writes are `INSERT … ON CONFLICT DO UPDATE … WHERE (columns) IS DISTINCT FROM (new values)`
  (`bulkUpsert`, `bulkUpdate`), so a row that has not changed on chain is not touched; `updated_at` moves only on a
  real change. Re-reading pages already stored writes only rows whose payout, edits or deletion changed since.
- **No double writers.** `commitPage` moves the cursor only if it still holds the value the page started from;
  otherwise the page is rolled back (`IngestConflictError`), and the job logs that stream as "yielded to a
  concurrent pass" (not a failure): the other pass already wrote that page and carries on from it. Streams
  without a cursor (moderation, refresh, series, derived) write idempotent values, so two passes writing the same
  row write the same thing. Checked 2026-12-20 with a full pass and four light passes running at once (and the
  server's own pass writing too): the full pass's `content` yielded to a light pass, nothing failed, and the
  mirror held exactly the 1,336 posts and snaps HafSQL had in the id range checked; the `reply` table had no
  duplicate ids. No lock is needed: a light pass is never blocked by a full one (they only contend on a cursor
  row for the length of one page transaction).
- **Gentle on HafSQL.** All access through `hafsql.query` (pool of 5, retry, circuit breaker), sequential, indexed
  or id-bounded queries, `PAGE_PAUSE_MS` between pages.

## 4. Measured (dev machine, database through an SSH tunnel)

| Pass | Result |
|---|---|
| First (7-day backfill) | 4,268 communities; 12,393 posts and snaps in 62 pages; refresh set reply stats on 6,521. 138 s in all; HafSQL 89 queries, 78 s. |
| Second (2 min later) | 2 new items; refresh wrote 15 changed rows (new replies, payouts). 28 s, of which refresh 24 s. |
| Killed after 7 s, rerun | the cursor had advanced by the pages committed; the rerun continued from there. |

Content pages cost about 0.9 s on HafSQL (bodies, ~1 MB) and 0.7 s writing through the tunnel. The refresh is ~19
HafSQL queries (13 key lookups, 1 thread aggregate over the window's id range, 5 snap-reply lookups).

| 2026-12-20, first pass with the new streams | replies: 44,916 in 45 pages, 77 s (46 HafSQL queries, 46 s on the node); automated 0.65 s; moderation of 1,000 new-to-it rows 3.3 s; refresh 13,251 items, 21 queries, 28–30 s (the hivemind joins ride on the existing state lookup); derived 13,518 rows once, 15 s; series 8,354 rows, 0.4 s. |
| 2026-12-20, steady state | full pass 38 s (refresh 29 s of it); light pass 3.3–6 s, 2–4 HafSQL queries. |

## 5. Automated repliers (the detector)

An account is automated for reply counting when, over the last 7 days of replies (its replies in its own threads
left out), it wrote at least 20 replies on at least 5 posts and either its distinct openings
(`replyFingerprint`) per reply are at most 0.15, or one opening covers at least 80 % of its replies
(`AUTOMATED_REPLIER`, `isTemplatedReplier` in `src/domain/feed/feed.ts`). Manual corrections go in
`AUTOMATED_ACCOUNT_OVERRIDES` in the same file.

How the thresholds were chosen (a week of replies, 2026-12-20): with a full-body fingerprint, `actifit` (amounts in
every reply) had 167 distinct bodies in 537 replies and `pizzabot` 107 in 417, so whole bodies miss bots that vary
the tail. With the first 60 characters of the skeleton, templated bots fall to a ratio of 0.00–0.10 (actifit
0.00, hivebuzz 0.05, pizzabot 0.13) and conversational people sit at 0.30 and above (bitandi 0.30, yalloveme 0.46,
slwzl 0.55), with a thin band between. 51 accounts were automated on the first run (50 detected, 1 manual); the
list with evidence is in `automated_account`.

Known misses and debatable calls: `hivebits` opens each reply with the replier's name (ratio 0.31) and
`kgakakillerg` rotates a few pasted walls (0.15+): both are manual entries. People whose replies are almost all
tip commands (`bradleyarrow` "!BBH Posted using …", `secret-art` "Have some !BEER", `candy49` "!BBH") are flagged:
their replies are not discussion, but they are people; move one to `human` if that is wrong. Link-droppers
(`farazarif`, `lee1938`) stay human.

## 6. Known gaps

- **Language** is not available from HafSQL cheaply, so the mapper detects it (§10). Communities carry a declared
  `lang`, which is not the post's language.
- **Edits after the refresh window** are not picked up (rare; such content leaves the feed after 7 days anyway).
- **Deeper replies to snaps** are not in a snap's reply count (direct replies only).
- **Snaps timeline (2026-12-23):** reads the existing `content` rows with `kind = 'SNAP'` (index
  `(kind, created_at desc)`); no stream or migration was added for it. Measured through an SSH tunnel: about 535
  snaps a day across the four containers (peak.snaps 211, ecency.waves 257, sportsbites 53, leothreads 14). At
  request time only keyed HafSQL reads are made: the newest container post to reply into (≈ 0.9 s cold, 0.17 s
  warm, cached 5 minutes) and, for a reply permalink outside the mirror, a walk up its parents to the snap
  (≈ 0.19 s, unique index, at most 50 levels, cached). On 2026-12-23 the mirror's newest snap was ~5 h behind the
  chain: check that the light pass is running on the server.
- **Reply edits and deletions** after ingest are not followed by the `reply` mirror; a deleted reply's author
  still counts as a replier for that post.
- **Hivemind lag**: a brand-new post's own moderation flags (community mute) arrive with the next refresh if
  hivemind had not indexed it during the light pass; its author's standing is checked at once.
- **The `required_auths` field** of a like is not checked; LIKES_SPEC §3 does not mention it.

## 7. Search column (migrations `20261224080000_content_search` … `20261224080500_content_search_index`, 2026-12-24)

The ingest code is unchanged. Search uses one stored column on `content`, maintained by the database:

- `search_vector tsvector`. Built by `content_search_document(title, tags, body)`. It uses the `simple` config
  (posts are in many languages, so there is no stemming) over `search_fold()`, which lower-cases and folds
  accents with a 57-character `translate` map (so `café` matches `cafe`). The weights are: title A, tags B, and
  the body D. For the body, only the first 10,000 characters are used, with HTML tags, URLs and entities blanked.
  Both functions are IMMUTABLE SQL over built-ins. No extension is needed.
- Two triggers that fill it:
  - `content_search_vector_insert`: `BEFORE INSERT`, on every new row (about 0.2 ms each).
  - `content_search_vector_update`: `BEFORE UPDATE OF title, tags, body`, with a `WHEN` clause so it runs only
    when one of them really changes, or the vector is still null. The `WHEN` clause matters: the ingest's
    content upsert (`CONTENT_WRITE`) names title, tags and body in its SET whenever any column of the row
    differs (a payout change), and `UPDATE OF` fires on any column named in SET. The stats, moderation and
    derived writes do not name them at all.
- A GIN index, `content_search_vector_idx`.
- **Applying it on the live database** (each migration file is one transaction):
  1. `080000`: the functions, the column (metadata only) and the triggers. It holds ACCESS EXCLUSIVE on
     `content` for milliseconds. `lock_timeout` is 15 s, so it fails instead of queueing behind a long
     transaction, which would block reads.
  2. `080100` … `080400`: backfill 5,000 rows each, by id. These lock only their own rows, for about 1–3 s each.
     Inserts never wait. An ingest update of one of those rows waits at most that long. Only `search_vector` is
     named in SET, so the update trigger does not fire and nothing is computed twice.
  3. `080500`: backfills any rows left (normally none), then runs a plain `CREATE INDEX` (CONCURRENTLY cannot
     run inside a migration transaction). It holds a SHARE lock while it builds: reads go on, but writes to
     `content` wait, for an estimated 2–5 s at ~18,000 rows.
  - Every step is idempotent. If one fails (a lock timeout), run
    `prisma migrate resolve --rolled-back <name>` and deploy again.
  - Expected total: about 10–20 s. The longest write stall on any single row or on the table is a few seconds.
  - The log shows six "Applying migration" lines.
- **Measurements:**
  - On 2026-12-24 the table held 11,538 posts and 6,586 snaps. Computing every vector inline took 2.9 s.
  - Size: about 40 MB of vectors before TOAST compression, and a GIN index of roughly 10–20 MB.
  - At the full 30-day retention, everything is about 3x that. Growth is ~1,750 rows a day.
- **The query** (`src/domain/search/search.data.ts`) works in two steps:
  - An inner query takes the ids matching `websearch_to_tsquery('simple', search_fold($text))` through the index,
    under the feeds' public rules, newest first, `LIMIT 1000`.
  - The outer query computes `ts_rank_cd` and the Hot inputs (`hot-inputs.data.ts`) for those ids only.
  - The text is always a bound parameter.
  - EXPLAIN on the real column is still to do once it exists. Before that, the Posts and Snaps tabs show their
    error state, and nothing else depends on the column.

## 7b. Account ages (migration `20261225100000_account_age`, 2026-12-23)

Table `account_age (account PK, created_at, fetched_at)`: when each author of mirrored content created their
Hive account, for the New users feed (RECOMMENDER.md §12). Public chain data that never changes, so a row is
written once and never refreshed or pruned (a few thousand short rows; authors who leave the mirror keep theirs).

- **One stream, two readers, one mapper, one writer.** `account-ages` (light) takes the authors of mirrored
  posts and snaps with no row, those with the newest content first, at most `ACCOUNT_AGE_INGEST.maxPerPass`
  (2,000) per pass (`src/domain/user/account-age.ts`). HafSQL passes read `hive_accounts` by its unique name
  index in batches of 1,000 (`name = ANY`); chain passes call `condenser_api.get_accounts` 100 names at a time.
  Both go through `toAccountAgeRows` and one `bulkUpsert`. A name the source does not know yet (hivemind trails
  the chain by a few blocks) gets no row and is asked again next pass; `details.notFound` counts them.
- **No separate backfill**: on an empty table the same query is the backfill. Measured on the live mirror
  (2,724 authors): 3 HafSQL queries of 1,000 names, 182 / 191 / 506 ms, every name found, so two light passes
  fill it. Afterwards a pass asks only for the few new authors (zero queries when there are none).
- hivemind's `created_at` was 3 s earlier than the chain's `created` on the 5 accounts checked: negligible.
- Index `account_age_created_at_idx` (`created_at DESC`): the feed reads "accounts created since X" (the young
  accounts are a few hundred of the few thousand).

## 7c. Reblogs (migration `20261227090000_reblog`, 2026-12-27)

Table `reblog (account, author, permlink) PK, op_id, reblogged_at`, with indexes `(author, permlink)` (a post's
count and its rebloggers), `(account, reblogged_at DESC)` (the Following feed's reblog entries, a profile's
Blog view, the interest profile) and `(reblogged_at)` (retention). Additive: one new table, nothing else
changes. Not applied by the coding agent; `pnpm db:migrate` applies it.

- **Why a mirror table and not request-time HafSQL:** the Following feed merges reblogs of the followed
  accounts into one ordered, keyset-paged list with their own posts. That needs a join in our database;
  per-request HafSQL reads of `hive_reblogs` for hundreds of followed accounts would break §6 of CLAUDE.md.
- **Volume** (HafSQL, 24 h to 2026-12-24, `docs/HAFSQL_NOTES.md` §8b): ~1,430 reblog operations a day under
  both ids, ~1,270 stored after hivemind's rules (469 accounts, 731 posts), 289 of them reblogs of one's own
  post, which we keep too since 2026-12-25 (they put a community post on its author's blog); 180 days ≈
  230,000 short rows (≈ 35 MB with indexes). Each light pass adds one HafSQL query (~15 ms on the node, ~0.24 s round trip).
- **First run** starts `RETENTION_DAYS` (30) back, so every mirrored post's count is complete: ~37,500 rows, ~90
  pages, capped at 40 pages a run (three light passes).
- **Rules** (`parseReblogOperation`, `planReblogChanges` in `src/domain/reblog/reblog.ts`): a two-element array
  `["reblog", {account, author, permlink}]`, `account` = the single posting signer; `delete: "delete"` undoes;
  the latest operation per (account, post) wins, a repeat changes nothing; targets are not checked (readers join
  the mirror). Each page's writes and cursor are one transaction; the rebloggers' interest profiles are
  marked dirty in it (not for one's own reblog).
- **One's own reblog** (migration `20270101090000_reblog_own_backfill`, 2026-12-25): kept, because hivemind's
  blog leaves out community posts their author did not reblog, and the Blog view follows it
  (`ON_AUTHORS_BLOG` in `reblog.data.ts`). Readers that mean "shared by others" leave it out
  (`SHARED_BY_OTHERS`: the count, who reblogged, the interest profile); "Reblogged by" never shows it (the
  author's own post is there on its own). The migration clears the stream's cursor, so it backfills its 30 days
  again (three light passes); until then such community posts are missing from the Blog view only. Right after
  "Also show on my blog", `indexOwnReblog` writes that one reblog at once (docs/AUTH.md §9).
- **Retention:** 180 days by reblog time (the interest profile's lookback).

## 8. Snap communities (migration `20261225090000_content_snap_community`, 2026-12-23)

`content.snap_community`: the community a snap names in its `json_metadata.tags` (`taggedCommunityOf`: the first
`hive-NNN` tag), `""` when it names none, NULL for posts and for snaps not derived yet. The Snaps timeline's
community filter reads it through the index `(snap_community, created_at DESC)`. It is the marker MyCommunity's
own snap filter uses (`tags.includes(<community>)`) and the one its composer writes (`[<community>, "snaps", …]`).

- New snaps get it from the mapper (`toContentRecord`), in the light pass.
- Snaps stored before the column: the `snap-communities` stream (full pass only) re-reads their tags from HafSQL
  by key, 500 a batch (about 14 keyed queries for the ~6,800 snaps mirrored on 2026-12-23), then is a no-op.
- The migration adds the column (metadata only) and the index (a SHARE lock for about a second). Apply it before
  deploying the code: the content upsert names the column.

Measured on HafSQL, 7 days to 2026-12-23 (4,384 snaps in our four containers), a community tag other than the
container's own community:

| Container | Snaps | With a community tag | Communities (most snaps) |
|---|---|---|---|
| `peak.snaps` | 1,719 | 592 (34 %) | 9: Threespeak 207 (3Speak app), HiveSuite 141 (HiveSuite), Snapie 120 (Snapie, HiveSnaps), MyCommunity App 60 (sportsblock app), HivePosh 52 (scrobblelife), Draw A Day 5 and SkateHive 5 (PeakD / SkateHive users) |
| `ecency.waves` | 1,750 | 0 | none: Ecency writes `["ecency", "waves", …]` |
| `leothreads` | 354 | 0 (1 snap tags LeoFinance, the container's own) | none |
| `sportsbites` | 561 | 0 other; about 85 % tag `hive-115814`, Sportsblock, the container's own | — |

So the marker mostly names the app a snap was written in (its app community), rarely a topical community chosen
by the author. `liketu.moments` (not a container of ours, 40 snaps a week) puts its own community in
`json_metadata.community`.

## 9. Hive API fallback (2026-12-23, feature/ingest-fallback)

When the public HafSQL node is down or badly behind, the mirror would stop and every feed (Hot, New, For you,
Snaps, search) would go stale. The owner decided that on-chain data is the fallback for HafSQL, so the ingest
then reads Hive API nodes instead, through the hive-rpc gateway (its node failover).

### Inventory: what each stream reads and its chain counterpart

| Stream | HafSQL read | Cursor | Chain source | On the chain |
|---|---|---|---|---|
| `content` (light) | `comments_table` root posts and snaps by id | comments_table id | `block_api.get_block_range` (which posts and snaps were written, edited or deleted) + `bridge.get_post` per touched key (what it is now) | **wired**, `ingestChainBlocks` |
| `moderation` (light) | hivemind facts for new rows | none | the bridge post's `stats` / `author_role` (`bridgeModerationFacts`) | **wired**, written with each chain row |
| `likes` (light) | `operation_custom_json_view` `like` ops by op id | op id | the same blocks (custom_json `like`); targets from our mirror, else `bridge.get_post` | **wired**, in the same batch and cursor as content; the likes stream itself only expires pending likes |
| `reblogs` (light) | `operation_custom_json_view` reblog ops by op id | op id | the same blocks (custom_json under `follow` or `reblog`), parsed by the same `parseReblogOperation` | **wired**, in the same batch and cursor as content (`writeReblogPage`); the stream itself is skipped and catches up from its cursor |
| `refresh` | state, reply counts, edits for the 7.5-day window | none | `bridge.get_post` for the 40 newest items + a rotating 60 (cursor `chain-refresh`) | **wired**, `refreshContentFromChain` |
| `replies` | `comments_table` replies by id | comments_table id | the blocks have them, but our `reply` key is HafSQL's id, which the chain does not give | skipped: its cursor waits and catches up |
| `communities` | `hive_communities`, all | id during a sync | `bridge.list_communities`, ~45 pages of 100 | skipped: re-synced every 6 h anyway; the directory changes slowly |
| `snap-communities` | `comments_table` tags of old snaps, by key | none | not needed: chain rows get `snap_community` from the mapper (the bridge's metadata tags) | skipped: only the HafSQL backlog needs it |
| `automated`, `derived`, `languages`, `video-embeds`, `series`, `profiles`, `retention` | none (our database) | — | — | run as usual |

**Why blocks plus `get_post`, and not `bridge.get_ranked_posts` / `get_account_posts`:** the blocks are complete
and ordered (no listing quirks: hivemind's ranked lists leave out some muted or deleted content and page by
key, which cannot resume a gap), the cursor is a plain block number, and the same reads give edits, deletes
and likes. They do not give the current body after an edit (edits are diffs), payout or moderation, so each
touched post or snap is read once with `bridge.get_post`, the call the request-time fallback already maps.
Load measured on api.hive.blog (2026-12-23): ~9 kB a block, 50 blocks in 0.3–0.8 s; 200 blocks (10 minutes
of chain) held 27 posts and snaps: 4 block calls + 27 `get_post` calls, 2.1 s in all.

### One source per pass, decided once (`decidePassSource`, `ingest-source.data.ts`)

1. `INGEST_FORCE_FALLBACK=true` (env, read in `src/config/env.ts`): the chain, HafSQL is not asked.
2. Two probes in parallel: HafSQL's head (`hafsql.dynamic_global_properties`, primary key, one attempt, 5 s)
   and the chain's last irreversible block (`condenser_api.get_dynamic_global_properties`, 5 s).
3. No Hive API node answers: HafSQL (there is nothing to fall back to).
4. The HafSQL probe failed with an availability error, classified by the request-time fallback's
   `hafsqlOutageOf` (breaker open, not configured, statement timeout, connection or capacity): the chain.
   Any other probe error (a bug) stays on HafSQL, so the streams show it.
5. Staleness: HafSQL answers but is more than `STALE_BLOCKS` (100 blocks, 5 minutes) behind: the chain.
   It normally trails by a few blocks; 5 minutes is the worst the mirror ever lagged with only the 5-minute
   full pass, so a slower HafSQL makes feeds staler than they have ever been, while hiccups of a minute or
   two do not cost a switch. Once on the chain, the pass returns to HafSQL only when it is within
   `RECOVER_BLOCKS` (20 blocks, 1 minute): hysteresis, so a HafSQL hovering near the threshold does not flip
   the source every 30 seconds.
   The lag is the larger of HafSQL's block lag and its **comments table's** lag (the newest row's age in
   blocks, read in the same probe query): a table that stops while blocks keep syncing is `content-stale`
   (§15). Hive gets ~4 comments a minute, so 5 minutes without one is not quiet but stopped.

`decideIngestSource` (`ingest-source.ts`) is the pure rule. The job logs the decision first on every pass
(`source=chain (breaker-open, chain lib 112779620)`), each chain stream adds `rpc=Nc/…ms` (Hive API calls and
their time) to its line, and the pass ends with `pass done in …ms (chain)`.

On a HafSQL pass, a stream with a chain alternative that fails with an outage error mid-pass (`content`,
`likes`, `refresh`) runs its chain alternative at once instead of failing the pass.

### Cursors and the hand-over

- **HafSQL's cursors never move on a chain pass.** Its streams are skipped or replaced, never run.
- **The block source's own cursor** is the `chain` row of `ingest_state`: the last block whose posts, snaps,
  deletes and likes are in our database. No migration: `ingest_state.cursor` is text and streams are rows.
  Each batch of blocks, its rows and the cursor commit in one transaction with the same compare-and-set as
  every page (`commitPage`), so a run is resumable and two passes never write the same batch.
- **HafSQL → chain:** with no `chain` cursor, the first chain run places it at the block of the mirror's newest
  post or snap (estimated back from the head at 3 s a block; missed blocks only make the estimate earlier)
  minus `HANDOVER_OVERLAP_BLOCKS` (200, 10 minutes), and writes it before reading anything. The overlap
  re-reads what HafSQL already mirrored; upserts by key make that a no-op. Never more than
  `MAX_CATCHUP_BLOCKS` (24 hours) back; an older gap is left to HafSQL.
- **Chain → HafSQL:** HafSQL's `content`, `likes` and `replies` cursors are where they stopped, so the first
  HafSQL pass re-reads everything since, with the HafSQL path's own mapping, ids and moderation; it rewrites
  the chain rows by key. When that pass's `content` stream has caught up, the job clears the `chain` cursor
  (`endChainFallback`); the next switch starts from the mirror again. Content the chain wrote ahead of HafSQL
  (at most `RECOVER_BLOCKS`) is in the mirror already and is re-read by HafSQL a moment later.
- Likes re-read by HafSQL change nothing: `planLikeChanges` applies the latest operation per key against the
  stored state, and repeats are no-ops, so the end state and counts are the same.

### Same rows, same mapper

A bridge post becomes the row HafSQL would give (`bridgeLookupRow`), then the one mapper `toContentRecord`,
then the content write `CONTENT_WRITE` (`writeChainContent`, `bridgeMirrorRow` in `content.data.ts`). So the
search-vector triggers fire as for HafSQL rows (title, tags and body are in the write), the community and tag
fields come from the same `communityOf` / `normaliseTags`, snaps are detected by the same `contentKindOf` over
`SNAP_CONTAINERS`, and the blocks are filtered by `isMirroredComment` (`content.ts`, the SQL `isMirrored`'s
twin). What the bridge cannot know is stored as the request-time fallback stores it, and corrected by the next
HafSQL pass:

| Field | On the chain |
|---|---|
| `source_id` | a row already mirrored keeps HafSQL's id; a new row gets the negative stand-in `bridgeSourceId` until HafSQL's content stream rewrites it. The refresh's reply scan ignores negative ids (`replyScanStart`). |
| `moderation` | from the bridge (`bridgeModerationFacts`); shared mute lists (`listed`) unknown: false |
| `reply_count` (refresh) | hivemind's `children`: every depth. Posts count the same; snaps count deeper replies too until the next HafSQL refresh |
| human reply stats | from our `reply` table as always; it does not grow on the chain (replies stream skipped) |
| like `op_id` | HAF's layout from block and position (`chainOperationId`); orders like HafSQL's ids |

Parity is tested (`content-chain.test.ts`): the same post and snap give the same record from both sources,
except the id.

### Bounds per run

| Bound | Value | Why |
|---|---|---|
| `MAX_BLOCKS_PER_RUN` | 200 blocks (10 minutes), `BLOCKS_PER_CALL` 50 | a 30-second light pass catches up 20× faster than the chain moves and never overruns |
| `MAX_POST_CALLS_PER_RUN` | 60 `get_post` (and like target) calls | the range is cut at the block where they run out; a first block busier than that is still read whole |
| `CHAIN_RUN_BUDGET_MS` | 15 s | no new batch starts after it |
| `HIVEMIND_HOLD_BLOCKS` | 100 blocks | a post seen in a block this recent that the node's hivemind does not have yet holds the cursor before its block; older misses are counted (`missing`) and skipped |
| refresh | 40 newest + 60 rotating `get_post` | every 5 minutes; a full rotation of the window (~13,000 items) in ~11 h, instead of 13,000 calls a pass |

Catch-up after a long outage is resumable from the cursor and capped at `MAX_CATCHUP_BLOCKS`. Expected Hive API
load on the chain: steady light pass 1 head + 1 block call + ~1–2 `get_post` (a 30-second slice holds ~1.5
posts and snaps) — under 1 s; catching up, 4 block calls + up to 60 `get_post` — 2–8 s; full pass refresh
100 `get_post`, 5 at a time — ~10 s. On a HafSQL pass the decision adds 1 HafSQL query (primary key) and
1 Hive API call per pass.

### Observability

`/api/health` → `fallback.ingest` (read from `ingest_state`, since the ingest is another process):
`source` (`chain` while the `chain` cursor is set and was written in the last 10 minutes), `chainRunAt`,
`behindBlocks` / `behindSeconds` (chain head minus the chain cursor on fallback, minus HafSQL's head
otherwise) and `caughtUpAt`.

### Trying it locally

`INGEST_FORCE_FALLBACK=true pnpm ingest:light` against a throwaway database (never the live one). Not run end
to end on 2026-12-23: no local Postgres was available; the block reader, harvest and mapper were run against
api.hive.blog without a database (numbers above), the rest is covered by unit tests.

### Not done

- `replies` and `communities` have no chain path (above).
- Snap reply counts on the chain include deeper replies; the human reply stats freeze until HafSQL is back.
- Edits and payouts of items outside the refresh's newest-plus-rotation slice lag by up to the rotation time.

## 10. Language (2026-12-23)

`content.language`: `pt`, `en`, `es` or `und` (undetermined), null = not derived yet. Detected by
`detectLanguage` (`src/domain/content/language.ts`, pure, no dependency): a vote of each language's most frequent
function words over the plain text of the title and body (`toPlainText`), plus a few spelling marks (ã, -ção; ñ, ¿,
-ción). Italian, French, German and Polish vote too, so their posts are `und`, not a wrong guess; other scripts,
under 40 letters or a close call are `und`. A bilingual post with English (`[ESP/ENG]`, `[PT-BR/EN]`) gets its
Portuguese or Spanish part's language. Display and filters only; **not used in ranking**.

- New and edited rows get it from the mapper (`toContentRecord`), in the light pass. No migration: the column was
  in the first schema.
- Rows stored before: the `languages` stream (full pass only) detects it from the stored title and body, no HafSQL,
  500 a batch, at most 20 batches (10,000 rows) a pass, then is a no-op. About 0.2 ms a post.

Measured on 2026-12-23 (1,500 recent root posts and 400 snaps from HafSQL; 100 posts from the top Portuguese and
Spanish communities from a Hive API node), checked by reading them:

| Sample | pt | es | en | und |
|---|---|---|---|---|
| 1,500 recent posts | 18 (all right) | 251 (21 read, all right; most are bilingual es/en) | 1,045 (21 read, all right) | 186 (mostly Chinese, Korean, Arabic, Cyrillic, German, Italian, Polish; 2 of 21 read were English product or photo posts) |
| 400 snaps | 0 | 5 | 122 | 273 (too short) |
| 20 posts in `pt` communities | 20 | | | |
| 80 posts in `es` communities | 1 | 51 | 28 (monolingual English posts in Hive Food, Writing Club, Aliento, whose declared `lang` is `es`) | |

So precision is high on the read samples; the cost is recall on short text (most snaps are `und`). A
dependency would not change that much for snaps: n-gram detectors (`franc` and its smaller builds, pure JS; `cld3` /
`fastText` lid.176, native or WASM with a model of megabytes) are also unreliable on a sentence or two. Not added.

## 11. Lead videos and video-link lines in excerpts (migration `20261228090000_content_video_embed`, 2026-12-23)

`content.video_embed`: the source URL of the video a body leads with, "" when it leads with none, null = not derived
yet. `leadVideoOf` (`src/domain/content/content.ts`, pure): the first picture or player in the body, in order; when
that is a video we play in place (`embedOf`, the renderer's one detection: an `<iframe>` / `<video>` source, or a
link alone on its line whose text is the URL, any link for a video file), its URL. Read back through
`postVideoOf` (`src/domain/post/post-video.ts`), which checks it again with `embedOf`, for the card's
`PostSummary.video`; the card's still is the post's first image (`images[0]`), else the provider's own still
(YouTube), proxied.

- **Source: the body, not `json_metadata.video`.** The renderer plays what the body says, so the card plays the
  same video the page does, and the mirror keeps the body (not json_metadata), so the backfill needs no HafSQL.
  For 3Speak the two agree: its app writes `json_metadata.video.url` = the body's first line
  (`https://play.3speak.tv/embed?v=…`) and `video.thumbnail` = `json_metadata.image[0]`, a full-size
  images.hive.blog image, which is what `images[0]` already holds (checked on `@vitorinov1deos/relquia-78`).
- New and edited rows get it from the mapper (`toContentRecord`) on both sources (HafSQL and the chain, which
  maps through the same function).
- Rows stored before: the `video-embeds` stream (full pass only), from the stored body, 500 a batch, at most 20
  batches (10,000 rows) a pass, then a no-op. Measured on the whole mirror (19,020 rows, 2026-12-23): `leadVideoOf`
  takes 178 ms in all (under 0.01 ms a row), so two passes of a few seconds each, mostly reading bodies. It
  finds 1,176 rows that lead with a video: posts 3Speak 443, YouTube 202, Liketu 9; snaps 3Speak 376, YouTube 139,
  Skatehive 4, PeakD 3.

The same migration changes the excerpt rule: `excerptOf` leaves out a line that is only a link to a video we play
or to a 3Speak page, behind "▶" or emphasis or not ("▶ [Watch on 3speak.tv](…)", "*[▶ Watch Video](…)*",
"[Watch clip](…mp4)"). The migration sets `excerpt` to NULL on the ~1,100 rows whose body links to a video host
(one 0.4 s scan); feeds derive a NULL excerpt from the body at read time, and the `derived` stream writes them
again from the stored body in its next pass (about 1 s). 508 stored excerpts change.


## 12. Cross-posts (migration `20261231090000_content_cross_post`, 2026-12-25)

`content.cross_post_author` / `content.cross_post_permlink`: the post a mirrored root post cross-posts, from
`crossPostOf` in the mapper (`toContentRecord`; both sources, since the block source goes through the same
mapper): json_metadata `original_author` / `original_permlink` with the `cross-post` tag (ours, Ecency, PeakD),
else the body's lead line "This is a cross post of [@author/permlink]…" (what Hive.blog reads). NULL for every
other row and for snaps. The migration fills the rows already mirrored from their stored body (the mirror keeps
no json_metadata; every sampled cross-post has the lead line): a LIKE prefilter over root posts, about 150 rows.
No stream: new and edited rows get the columns from the mapper. Readers: docs/RECOMMENDER.md "Cross-posts".

## 13. For you discovery (migration `20270102090000_for_you_discovery`, 2026-12-25)

Additive: `account_age.reputation` / `reputation_at`, `interest_profile.terms` / `fatigue`, and three tables:
`term_frequency`, `content_term`, `post_read_stats`. Not applied by the agent; until it is, the Hot snapshot query
(which now joins the new tables) fails, so the migration must run with the deploy that ships this code.

- **`reputations`** (full passes): keeps `account_age.reputation` fresh for authors of the candidate window, for For
  you's spam floor (docs/RECOMMENDER.md "Discovery") and the number post cards show after the author's name
  (`AUTHOR_REPUTATION_COLUMN` in the feeds' own query; `storedReputations` for rows read from the chain). Display
  and the floor only: nothing ranks by it. About 2,000 authors a week, so one or two passes a day do
  any work: 2 HafSQL queries of 1,000 names (0.4–0.7 s each, measured 2026-12-25 on the public node), or 20
  `get_accounts` calls of 100 on chain passes.
- **`terms`** (full passes, our database only): (1) at most daily, recounts `term_frequency` from `ts_stat` over 30
  days of root posts (about 1 s, ~64,000 words kept); (2) the best 10 words of up to 400 posts of 30 days without
  words (or edited since) into `content_term` (about 6 ms a post: 2.4 s for a full batch; the initial backlog of
  ~14,500 posts clears in about 37 passes, three hours; then a few posts a pass); (3) drops rows of posts older than
  30 days.
- **`read-stats`** (full passes, our database only): deletes and rewrites `post_read_stats` from `reading_event` of
  7 days in one transaction: per root post, distinct readers shown it or opening it, readers who opened it, and the
  sum of their completion (dwell ÷ expected reading time, capped at 1; the READING constants). Author's own events
  and those of accounts with personalisation off are left out. Aggregates only: a cleared history (its events are
  deleted) or personalisation switched off stops counting at the next full pass (within 5 minutes). Not measured (`reading_event` is a user table the agent may not read); it reads the 7-day slice by
  the `created_at` index and groups it once.

## 14. For you network (migration `20270103090000_for_you_network`, 2026-12-25)

Additive: `interest_profile.network` (JSONB, default `{}`) and `network_at`. Not applied by the agent; until it is,
reading a stored profile fails (it selects `network`), so the migration must run with the deploy that ships this code.

- **`network`** (full passes, HafSQL; skipped on chain passes): first empties the network of accounts with
  personalisation off (one UPDATE), then refreshes up to 10 active readers (built profile, changed in the last 30
  days, personalisation on) whose network is missing or over 24 h old, never-refreshed first. Per reader: the authors
  of the last 7 days' public posts (our mirror, automated accounts left out, read once per pass), then four indexed
  HafSQL queries of at most 10 s each and no retry: the reader's follows with each one's following count, the
  overlap aggregate over the 500 newest non-hub follows (hivemind's `follows_pkey`, ~55 ms on the server, 0.5–0.9 s
  wall), the candidates' follower counts, the reader's mutes. About 1.2–2 s per reader (measured 2026-12-25 for
  accounts following 310, 850 and 1,724), so at most ~20 s a pass, on one pooled connection at a time; with a few
  dozen active readers, one or two passes a day do any work. A failed read keeps what was stored and waits a day.
  A follow or unfollow sets `network_at` to null, so the next full pass refreshes that reader. Rules and numbers:
  docs/RECOMMENDER.md "Network".

## 15. Renumbered comments_table ids and the stale-mirror alarm (2026-12-26, fix/ingest-stale-content)

**Incident.** From 2026-12-26 01:09:57 UTC the mirror got no new post or snap for ~15.5 hours, while every
light pass logged `source=hafsql (healthy, HafSQL 0 blocks behind)` and `content: read=0 written=0` and
exited 0. Cause, measured on the public node at 16:47 UTC (read-only):

- `hafsql.comments_table` was current (newest row created 16:46:57) but its ids had been **renumbered**: its
  max id was 137,873,418, below our `content` cursor 138,029,647; the post our 01:09:57 pass stored as
  138,029,647 (`perlyta/-sharing-special-moments-with-special-people--4c4`) now has id 137,869,223 (all ids
  ~160,424 lower). Ids by hour are still monotonic in the new numbering. So `id > cursor` found nothing, and
  would have found nothing for ~26 days (until new ids passed the old cursor at ~6,000 comments a day), then
  skipped everything in between.
- The `replies` stream has the same kind of cursor, so it stalled too. The refresh counted replies from the
  lowest *stored* `source_id`, above every new id, so it wrote `reply_count = 0` on every refreshed post and snap.
- Not affected: `likes` and `reblogs` (operation ids, which are block-based: their cursors were minutes old,
  likes are just rare) and hivemind (`hive_state.last_completed_block_num` current, `hive_posts` ids normal).
- Why nothing caught it: the source check looked at blocks only, and `/api/health` had no figure for the
  mirror's content.

**Fix.**

- **Re-anchor** (`reanchorIfRenumbered`, `ingest.data.ts`; used by `content` and `replies`): when a stream's
  first page is empty, one primary-key query reads the table's max id; below the cursor (`isRenumbered`)
  means renumbered. The stream then restarts from the first comment created after its last stored row's time
  (the mirrored row with the cursor's id; else the newest it stored) minus `REANCHOR_OVERLAP_MS` (30 min), and
  reads on in the same run. Upserts by key make the overlap a no-op for content (its `source_id` takes the new
  number); replies are keyed by id, so the run then deletes replies stored twice (`removeDuplicateReplies`, the
  higher, old-numbering row goes). Its log line says `renumberedFrom=… tableMaxId=… reanchoredTo=…`. Cost on a
  quiet pass: one more primary-key query (~0.4 s).
- **The refresh** takes its reply-scan bound from the ids HafSQL has now (`selectState` selects `c.id`), and
  rewrites stored `source_id`s that differ (`SOURCE_ID_WRITE`): the first full pass after the fix restores every
  zeroed reply count in the window.
- **Detection** (`decideIngestSource`): the probe reads the comments table's newest row with the block head in
  one query; no comment for `STALE_BLOCKS` while blocks are current is `content-stale` and puts the pass on the
  chain (§9). A renumbering does not trip it (the table is current); the re-anchor handles that.
- **Alarm**: `/api/health` → `fallback.ingest.newestContentAt`, `newestContentAgeSeconds`,
  `hafsqlCommentsAgeSeconds` and `contentStale` (newest mirrored post or snap older than `MIRROR_STALE_SECONDS`,
  30 minutes: at the quietest the mirror gains 45–85 items an hour). `contentStale` makes the body's `status`
  "degraded", whatever the gateways say, but **never the HTTP code**: `healthHttpStatus` (`src/domain/system/system.ts`)
  answers 503 only when a gateway is failing, as before. Stale mirror + healthy gateways = HTTP 200 with
  `status: "degraded"` and `contentStale: true`; a failing gateway = 503 either way; all fresh = 200 and "ok".
  Why: the deploy script stops the ingest timers, restarts the app and rolls back on a non-2xx health check. The
  first build of this fix answered 503 on the stale mirror it was meant to repair, so every deploy rolled itself
  back before the ingest could run (2026-12-26).
- **Log alarm**: while the mirror is stale, every ingest pass ends with one error-level line from the job logger,
  `mirror stale: newest post or snap <time> (<n> min old, threshold 30 min) …` (`staleMirrorAlarm`, read by
  `readStaleMirrorAlarm`), so `journalctl` and log greps show it without anyone polling health.

**Catch-up after deploy.** The first light pass re-anchors `content` at 00:39:57 (01:09:57 minus 30 min) and reads
every post and snap since in pages of 200 (by then about 16–17 h, ~1,100–1,300 items, ~7 pages of ~1 s, 250 ms apart:
~8 HafSQL queries, ~10 s). The first full pass does the same for `replies` (~4,000–4,500 replies, ~5 pages of
1,000, ~6 queries) and the refresh restores reply counts, payouts, edits and deletions for the window with its
usual ~21 queries. No Hive API calls. If the interim chain fallback has already filled the gap, the re-anchor
starts at the stream's own last row all the same and re-reads it with HafSQL's ids (still bounded the same way).

**Limit.** Only a renumbering *down* is detectable this way. Ids renumbered *up* would make the stream skip rows
silently. The `contentStale` alarm catches what that leaves stale; the skipped rows themselves would not be read.
