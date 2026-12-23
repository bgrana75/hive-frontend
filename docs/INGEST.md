# Ingest — mirroring Hive into our database

> **Status: built 2026-12-19 (feature/ingest); light pass, reply mirror, moderation and feed-quality streams
> added 2026-12-20 (feature/feed-quality).** Runs as `pnpm ingest` (full pass) and `pnpm ingest:light` (light
> pass), one pass then exit, each on its own systemd timer (§1).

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
| Light | `pnpm ingest:light` (= `src/jobs/ingest.ts --light`) | `content`, `moderation`, `likes`, `series`, `profiles` | every 30 seconds |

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

**HafSQL load of the light pass:** 2 queries when nothing is new (content page, likes page: ~0.5 s each on
the node), 4 when something is (plus the moderation state lookup and the author lookup, ~0.5 s each). At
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

| Stream | Source | Cursor | Code |
|---|---|---|---|
| Stream | Light | Source | Cursor | Code |
|---|---|---|---|---|
| `communities` | | `hivemind_app.hive_communities`, all rows, paged by id | last id of a sync in progress, null between syncs | `community.data.ts` `syncCommunities` |
| `content` | ✓ | `hafsql.comments_table`: root posts and snaps, paged by id | last comments_table id stored | `content.data.ts` `ingestContent` |
| `moderation` | ✓ | hivemind, for mirrored rows with `moderation IS NULL` (new ones) | none | `content.data.ts` `moderateNewContent` |
| `replies` | | `hafsql.comments_table`: replies (not posts, not snaps), paged by id; bodies become a fingerprint and a word count | last comments_table id stored | `comment.data.ts` `ingestReplies` |
| `automated` | | our `reply` table | none (rewritten every pass) | `comment.data.ts` `detectAutomatedAccounts` |
| `likes` | ✓ | `hafsql.operation_custom_json_view`, `custom_id = 'like'`, paged by op id | last operation id (text: beyond JS safe integers) | `like.data.ts` `ingestLikes` |
| `refresh` | | `hafsql.comments_table` + hivemind for every mirrored item younger than `REFRESH_WINDOW_HOURS`; our `reply` table | none (a full pass) | `content.data.ts` `refreshContent` |
| `derived` | | our `content` table (stored bodies and titles) | none (rows with a NULL derived column) | `content.data.ts` `backfillDerived` |
| `snap-communities` | | `hafsql.comments_table` by key (snaps whose `snap_community` is NULL) | none (rows with a NULL column) | `content.data.ts` `backfillSnapCommunities` |
| `languages` | | our `content` table (stored titles and bodies) | none (rows with a NULL `language`; at most 10,000 a pass) | `content.data.ts` `backfillLanguages` |
| `series` | ✓ | our `content` table | none (one UPDATE) | `content.data.ts` `computeSeries` |
| `profiles` | ✓ | our `like` (new since the cursor), `bookmark`, `interest_signal`, `reading_event` | the likes stream's cursor it last saw | `interest-profile.data.ts` `rebuildInterestProfiles` |
| `retention` | | our `content` (older than `RETENTION_DAYS`), `signing_audit` (older than 90 days, `SIGNING_AUDIT_RETENTION_DAYS`), `image_upload_audit` (older than 90 days, `IMAGE_UPLOAD_AUDIT_RETENTION_DAYS`), `pending_action` (expired), `reading_event` (older than 90 days, `READING_EVENT_RETENTION_DAYS`) | none | `ingest/retention.data.ts` `pruneRetention` |

(`excerpts`, the earlier name of `derived`, may still have a row in `ingest_state`; nothing reads it.)

- **Communities** are re-synced at most every `COMMUNITY_SYNC_INTERVAL_HOURS` (6). There are about 4,300.
- **Content**: root posts (except the containers' own posts) and snaps (top-level replies to a `SNAP_CONTAINERS`
  account), not deleted. The first run starts `BACKFILL_DAYS` (7) back.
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
  dwell) older than 90 days; the interest profiles built from them are kept. Likes are kept: a like never expires.
  Signing and image upload audit rows go after 90 days, expired pending actions at once. Each part runs on its own:
  when one fails (say a table not migrated yet), the others still delete and the run is recorded, then the stream
  fails naming the part (`retention: failed after …ms: retention part(s) failed (the others ran): reading events: …`).

All ingest constants are in `src/domain/ingest/ingest.ts`; the container and shared mute lists in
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
