# HafSQL notes — what we use beyond the `hafsql-hive` skill

> Companion to the `hafsql-hive` skill (github.com/rantree-hive/hafsql-hive). Read the skill first; this file only
> adds what it does not cover. Everything here was run against the public instance
> (`hafsql-sql.mahdiyari.info`) on **2026-12-19**. Timings are single runs on a shared node, so treat them as
> "fast" or "slow", not as benchmarks. Schemas can change with a HafSQL or hivemind release: re-check before relying
> on a column.

## 1. Traps found while probing

| Trap | Symptom | Fix |
|---|---|---|
| `hivemind_app.*` time columns (`created_at`, `payout_at`, …) are `timestamp` **without** time zone, holding UTC. node-postgres reads them as local time. | Times off by the server's UTC offset (we saw 8 hours). `hafsql.comments.created` is `timestamptz` and is correct. | Select `created_at AT TIME ZONE 'utc'`, or set the `pg` type parser for OID 1114 to parse as UTC, once, in `src/server/hafsql`. |
| `statement_timeout` as a connection startup parameter | `unsupported startup parameter: statement_timeout` (also when passed in `options`). The node sits behind a pooler. | See the next row. |
| A plain `SET statement_timeout = …` after connecting (the skill's §15 pool code) | **Silently has no effect.** The pooler runs in transaction mode: consecutive statements on one client land on different backends (`pg_backend_pid()` changed between queries, and `current_setting('statement_timeout')` stayed at the server default of 45 s). | `BEGIN READ ONLY; SET LOCAL statement_timeout = N` in one round trip, then the query, then `COMMIT`. Verified: a 200 ms limit cancels a long query with 57014. `src/server/hafsql` does this. Costs one extra round trip (~165 ms from the dev machine); the rows are returned before the COMMIT's answer, so a caller waits for two (§17). |
| `hafsql.reblogs … WHERE account_name = $1 ORDER BY created_at DESC` | 4 s | Use `hivemind_app.hive_feed_cache` (§4) for "what this account posted or reblogged, newest first". |
| `count(*)` on `hafsql.follows` for a popular account | ~0.9 s for 33k followers | Read `followers` / `following` from `hivemind_app.hive_accounts_info_view`. |
| `hivemind_app.hive_notification_cache` | Only holds about the last 90 days | Fine for a notifications tab; not a history source. |
| `hafsql.comments.id` vs `hivemind_app.hive_posts.id` | Different id spaces | Join on author + permlink, never on id. |
| `hafsql.comments_table.id` is **not stable** (2026-12-26 ~01:10 UTC) | The node rebuilt the table: every id dropped by ~160,000 (the post at our cursor 138029647 became 137869223) while blocks and the table's rows stayed current. `id > stored cursor` found nothing for 15 h, and the refresh's reply-count scan from stored ids counted nothing. | Id cursors check the table's max id after an empty page and restart by time when it is below them (`reanchorIfRenumbered`); scans take their lower bound from ids read now, never stored ones; stored `source_id`s are rewritten by the refresh. `docs/INGEST.md` §15. |
| `hivemind_app.hive_votes_view WHERE author = $1 AND permlink = $2` | **Timed out** (2026-12-23): the view joins names in, so the filter cannot use an index | Resolve the post's id by its unique key and read `hive_votes` by `post_id` (§12b). |

## 2. Social graph

All `hafsql` social relations are views over hivemind tables, with account names already joined in.

| Need | Query on | Columns | Index used | Timing |
|---|---|---|---|---|
| Who A follows | `hafsql.follows WHERE follower_name = $1` | `follower_name`, `following_name`, `block_num` | unique `(follower, following)` | 360 ms for 1,722 rows |
| Does A follow B | `hafsql.follows WHERE follower_name = $1 AND following_name = $2` | | same | 166 ms |
| A's followers | `hafsql.follows WHERE following_name = $1` | | `(following)` | paginate; count is slow |
| Who A mutes | `hafsql.mutes WHERE muter_name = $1` | `muter_name`, `muted_name` | `muted_pkey (follower, following)` | 174 ms |
| A's follows and mutes together (the Following feed) | `(… follows WHERE follower_name = $1 LIMIT $2) UNION ALL (… mutes WHERE muter_name = $1 LIMIT $2)` | `name`, `muted` | both primary keys, index-only | 167–390 ms for 70 to 1,950 rows (2026-12-22, `readFollowGraph` in `src/domain/feed/following.data.ts`) |
| Blacklists | `hafsql.blacklists` | `blacklister_name`, `blacklisted_name` | | not timed |
| Shared mute lists | `hivemind_app.muted` / `follow_muted` | see §11 | `(following)` | 0.11 s for 2,400 authors |
| Reblog count of a post | `hivemind_app.hive_reblogs WHERE post_id = …` | | `(post_id)` | 168 ms |

There is no timestamp on follows, only `block_num`.

**The follow operation** (checked against real operations in `hafsql.operation_custom_json_view`, custom_id
`follow`, 2026-12-22): follow is `["follow",{"follower":"web3-tester-lab","following":"dilshadi4","what":["blog"]}]`,
unfollow the same with `"what":[]`, signed with `required_posting_auths: [follower]`. The same id carries
`["reblog",{account,author,permlink}]`. Mute is `what: ["ignore"]` (not offered yet).

**The viewer's state** (`src/domain/viewer/viewer.data.ts`, measured 2026-12-22 for one account and 40 recent
posts, each about one round trip of ~165 ms, so read at request time, cached 30 s per viewer):

| Need | Query | Timing |
|---|---|---|
| The viewer's votes on a page | `hivemind_app.hive_votes_view v JOIN unnest($2::text[], $3::text[]) k(author, permlink) ON … WHERE v.voter = $1` (unique index `(voter_id, author_id, permlink_id)`) | 169–191 ms |
| Whom of these authors they follow | `hafsql.follows WHERE follower_name = $1 AND following_name = ANY($2)` | 184 ms |
| Which of these communities they joined | `hafsql.community_subs WHERE account_name = $1 AND community_name = ANY($2)` | 169–175 ms |
| Which of these posts they reblogged (2026-12-24) | `unnest($2::text[], $3::text[]) k(author, permlink)` → `hive_accounts` / `hive_permlink_data` / `hive_posts` → `hive_reblogs r ON r.post_id = hp.id WHERE r.blogger_id = (SELECT id … WHERE name = $1)` | 1.35 ms on the node, ~170 ms round trip |

`hive_votes_view` columns: `voter, author, permlink, percent, rshares, weight, num_changes, is_effective`.
`hivemind_app.hive_posts.vote_rshares` equals the sum of the votes' rshares (net rshares; checked), so a comment
can be deleted when `children = 0 AND vote_rshares <= 0` and it is not paid out.

## 3. Communities

| Need | Query on | Notes | Timing |
|---|---|---|---|
| Community details | `hivemind_app.hive_communities WHERE name = $1` | `title`, `about`, `description`, `flag_text`, `subscribers`, `num_authors`, `num_pending`, `rank`, `lang`, `is_nsfw`, `settings` (jsonb) | 168 ms |
| Directory | `… WHERE rank > 0 ORDER BY rank` | 4,268 communities in total on 2026-12-19 (an earlier count said 5,487). There is a GIN full-text index on `title || about` (English config). | 166 ms |
| A user's subscriptions | `hafsql.community_subs WHERE account_name = $1` | `community_name`, `created_at` | 168 ms |
| Moderators and roles | `hafsql.community_roles WHERE community_name = $1 AND role_id >= 4` | `role` is text: `owner` (8), `admin` (6), `mod` (4), `member` (2), `guest` (0), `muted` (-2). `title` is the user's flair. | 166 ms |
| Posts in a community, newest | `hafsql.comments WHERE parent_author = '' AND category = $1 AND NOT deleted ORDER BY id DESC` | Index `(category, id)`. Simplest form, gives body and tags directly. | 207 ms |
| Same, with moderation flags | `hivemind_app.hive_posts WHERE community_id = … AND NOT is_pinned AND depth = 0 AND counter_deleted = 0 ORDER BY id DESC` | Needs joins to `hive_accounts` and `hive_permlink_data` for author and permlink. | 170 ms |
| Pinned posts | `hivemind_app.hive_posts WHERE community_id = … AND is_pinned AND counter_deleted = 0` | Partial index exists. | 168 ms |

**The community page's extras in one query** (2026-12-23, `getCommunityExtras` in `community.data.ts`): `flag_text`
(the rules), the team (`hafsql.community_roles`, `role_id >= 4`, limit 30) and the pinned post keys
(`hive_posts.is_pinned`, limit 5) as `json_agg` subqueries over `hive_communities WHERE name = $1`: 185 ms round
trip on hive-167922 (6 team members, 4 pins). Cached 15 minutes per community. On LeoFinance the owner role
belongs to the community account itself (`hive-167922`). Pinned posts are often older than our mirror; the
page reads the ones the mirror lacks in one keyed read (`chainContentByKeys`). The page never waits on this
query for its header, About box or New feed: rules and team stream into the About boxes, and only Hot's pinned
posts wait for it (§17).

A viewer's joined communities for the "Your communities" lists: `hafsql.community_subs WHERE account_name = $1
ORDER BY created_at DESC LIMIT 200` (one round trip, cached 30 s per viewer like the viewer state).

**Joining and leaving** (custom_id `community`, real operations 2026-12-22): `["subscribe",{"community":"hive-193552"}]`
and `["unsubscribe",{"community":"hive-130906"}]`, posting auth of the member. The same id carries moderation
ops (`setRole`, `mutePost`, `unmutePost` …), which we never sign.

## 4. Post state and ranking (hivemind)

`hivemind_app.hive_posts` carries what `hafsql.comments` lacks:

- **Moderation:** `is_muted`, `muted_reasons`, `is_hidden`, `is_pinned`, `is_nsfw` (meanings in §11).
- **Counts:** `children` (reply count), `total_votes`, `net_votes`.
- **Ranking scores:** `sc_hot`, `sc_trend`, both indexed for unpaid root posts.

Look a post up by author and permlink:

```sql
SELECT hp.id, hp.is_muted, hp.is_pinned, hp.is_nsfw, hp.children, hp.total_votes, hp.sc_hot, hp.sc_trend
FROM hivemind_app.hive_posts hp
JOIN hivemind_app.hive_accounts ha       ON ha.id = hp.author_id
JOIN hivemind_app.hive_permlink_data pd  ON pd.id = hp.permlink_id
WHERE ha.name = $1 AND pd.permlink = $2 AND hp.counter_deleted = 0;      -- 166 ms
```

Chain-wide Hot (same shape with `sc_trend` for Trending), 167 ms:

```sql
… WHERE NOT hp.is_paidout AND hp.counter_deleted = 0 AND hp.depth = 0
ORDER BY hp.sc_hot DESC, hp.id DESC LIMIT 20
```

`sc_hot` and `sc_trend` are payout-driven, so they reflect votes. We use them as a fallback sort only, never as an
interest signal (CLAUDE.md §6).

**Blog feed with reblogs:** `hivemind_app.hive_feed_cache (account_id, post_id, created_at)` lists everything an
account posted or reblogged, indexed `(account_id, created_at DESC, post_id DESC)`. 168 ms.

**Tags:** `hivemind_app.hive_post_tags (tag_id, post_id DESC)` with `hive_tag_data` gives newest posts for a tag in
194 ms. `hafsql.comments.tags @> …` (GIN) also works and returns the body in one step.

## 5. Comment trees

**Do not read a thread by its root key with a LIMIT.** `WHERE root_author = $1 AND root_permlink = $2 ORDER BY id
LIMIT n` uses the root index but must fetch and sort every row of the thread before the limit: on
`waivio.updates06/kws-hashtag` (479,146 replies, 18.4 MB of bodies) it hit the 30 s statement timeout, and even a
`count(*)` took 11.8 s. Fine for small threads (174 ms), unbounded for big ones.

**Walk down the parent index instead** (what `src/domain/comment/comment.data.ts` does): a recursive CTE from the
anchor row (post or comment, by the unique key) joining children on `(parent_author, parent_permlink)`, with the
LIMIT outside. Postgres stops the walk once it has enough rows, the order is breadth first (every direct reply
before any reply-to-a-reply), so a cut never leaves a reply without its parent.

```sql
WITH RECURSIVE t AS (
  SELECT c.id, c.author, c.permlink, c.parent_author, c.parent_permlink, c.deleted, 0 AS level
  FROM hafsql.comments_table c WHERE c.author = $1 AND c.permlink = $2
  UNION ALL
  SELECT c.id, …, t.level + 1
  FROM t JOIN hafsql.comments_table c ON c.parent_author = t.author AND c.parent_permlink = t.permlink
  WHERE NOT t.deleted AND t.level < 50
), page AS (SELECT * FROM t WHERE NOT deleted LIMIT 1001)
SELECT … FROM page JOIN hafsql.comments_table c ON c.id = page.id   -- bodies only for the page
  LEFT JOIN … hivemind flags and author standing (§11), all by unique indexes
```

Measured 2026-12-20 (EXPLAIN ANALYZE on the public node; wall time from a dev machine, bodies included):

| Thread | Replies | Rows | Execution | Wall |
|---|---|---|---|---|
| `waivio.updates06/kws-hashtag` | 479,146 | 1,001 | 657 ms cold, 16 ms warm | 1.28 s |
| `hive-grove/hivegrove-campfire-2026-12-14` | 1,217 | 1,001 | 78 ms cold, 21 ms warm | 0.88 s |
| `aafeng/macbook` | 7 | 8 | 0.4 ms | 0.17 s |
| one comment's subtree (`sacra97/hg-msg-mxminw3x`) | 6 | 7 | 0.4 ms | 0.17 s |

`hivemind_app.hive_posts.children` is the number of replies at every depth (1,217 for the campfire thread, checked
against the walk), so a page can say "N more replies" for what it did not load. Largest threads in our 30-day mirror
on that day: 1,294; daily "campfire" threads 755–1,217.

## 6. Snaps (microblog)

Snaps are replies to container posts owned by four accounts. Volume on 2026-12-19 was about 750 a day:
`ecency.waves` 301, `peak.snaps` 258, `sportsbites` 133, `leothreads` 56.

| Need | Query | Timing |
|---|---|---|
| Merged timeline | `hafsql.comments WHERE parent_author = ANY($containers) AND created > now() - interval '2 days' AND NOT deleted ORDER BY created DESC` | 173 ms |
| Following timeline | add `AND author = ANY($following)`; tested with 20 authors over 7 days | 215 ms |
| Replies to a snap | the comment-tree query in §5 does not apply (root is the container); use `(parent_author, parent_permlink)` and walk down | not timed |

Container accounts are an observation, not a chain rule (see the skill §18). Keep the list in one constant.
Not yet tested: the Following timeline with a realistic list of 1,000+ authors. If it is slow, the snaps mirror in
our own DB answers it.

## 7. Notifications

`hivemind_app.hive_notification_cache`: `dst` (recipient account id), `src`, `type_id`, `score`, `created_at`,
`payload`, `post_id`, `community`, `community_title`. Index `(dst, score)`.

```sql
SELECT n.type_id, n.created_at AT TIME ZONE 'utc' AS created, n.score, n.payload, sa.name AS src
FROM hivemind_app.hive_notification_cache n
LEFT JOIN hivemind_app.hive_accounts sa ON sa.id = n.src
WHERE n.dst = (SELECT id FROM hivemind_app.hive_accounts WHERE name = $1)
ORDER BY n.id DESC LIMIT 30;                                             -- 265 ms
```

Mentions are also in `hivemind_app.hive_mentions`.

**Types we show** (probed 2026-12-22 against acidyo, gtg, ecency, peak.snaps): 12 reply to a post, 13 reply to a
comment (`dst_post_id` = the replied-to content, `post_id` = the reply), 14 reblog, 15 follow, 16 mention
(`post_id` = the mentioning content), 17 vote (`post_id` = the voted content, payload the value as `"($0.19)"`).
Community types (2 subscribe, 4 role, 9 …) are not shown. The cache holds about 90 days. `bridge.account_notifications`
reads the same table with `score >= 25`; we use the same minimum. Columns: `id`, `block_num`, `type_id`, `dst`,
`src`, `dst_post_id`, `post_id`, `created_at` (zone-less UTC), `score`, `community`, `community_title`, `payload`.

**Our page query** (`SOCIAL_SQL` in `src/domain/notification/notification.data.ts`): a `MATERIALIZED` CTE over
`dst = (SELECT id …)`, `type_id = ANY($2)`, `score >= 25`, `created_at < $cursor`, the vote payload parsed and
filtered (`>= $0.02`) in SQL, `ORDER BY created_at DESC LIMIT 31`; then the actor (`hive_accounts_view`,
`is_grayed`, listed in the shared mute lists), the source post (types 12, 13, 16: permlink, roles, parent,
`left(body, 500)`) and the target post with the moderation columns (`HIVEMIND_POST_COLUMNS`). Bodies capped at 500
characters: full bodies tripled the transfer time.
Timings from the dev machine (each includes ~510 ms for the gateway's three round trips): 0.85–0.9 s warm;
execution 4.5–16 ms, planning 117–163 ms; cold first runs 1.2–4.3 s before the body cap.

**Incoming transfers and delegations** (`WALLET_SQL`): `operation_transfer_table` by `(to_account, id)` with
`from_account <> $1` and `amount >= 0.01` (sub-cent memo spam is common), and
`operation_delegate_vesting_shares_table` by `delegatee` with `vesting_shares > 0`, each bounded below by
`id_from_timestamp(now() - 90 days, true)` and above by the cursor, `LIMIT 31` per part. VESTS become HP with
the wallet's exact `vestsToHp` at the cached share price (`getVestingRatio`), not the float `vests_per_hive`.
0.5–1.2 s wall, execution 3–34 ms.
Traps: `hafsql.id_from_timestamp(t, true)` returns **NULL for a time after the head block** (so the first page has
no upper bound, not `now()`), and for an upper bound use `id_from_timestamp(cursor, false)` (the first id of that
block): rounding up returns an id inside the block, so operations at exactly the cursor's second are read twice.
Why this stays its own query and not the wallet history's (§14): the wallet pages ALL of an account's
financial operations by its operation sequence number; this one wants filtered incoming events in a time window,
merged with other sources on one time cursor. The row side is shared (exact amounts, `vestsToHp`, `amountOf`,
`memoOf`).

## 8. Search

The node has ParadeDB `pg_search` 0.25.3 with a BM25 index on `hivemind_app.hive_post_data (title, body)`, limited
to root posts.

- `SELECT id FROM hivemind_app.hive_post_data WHERE body @@@ 'skateboarding' LIMIT 10` works: 726 ms.
- Ordering by `paradedb.score(id)` failed with "Unsupported query shape". Ranked search needs more work, or a newer
  query form, before we can depend on it.
- `pgvector` 0.8.6 is installed on the node, but we have read-only access, so embeddings live in our own database.

Plan of record stays a full-text index on our own post mirror. Revisit this if ranked BM25 can be made to work.
**Built 2026-12-23:** posts and snaps are searched in our mirror only (`content.search_vector`, `docs/INGEST.md`
§7). The public node is never full-text searched. It answers only these account reads for People search
(`src/domain/user/user-directory.data.ts`). Every row becomes a `User` through the user entity's `toUser`:

- **Name prefix:** `hivemind_app.hive_accounts` has a unique btree on `name` (C collation). The query takes
  `WHERE name >= $1 AND name < $1 || '~'` inside a subquery with `LIMIT 500`, then joins `hive_accounts_view` by
  name (followers, reputation, metadata) and orders by followers. 4.5 ms of execution on the node for "sta"
  (500 names); 170–200 ms round trip from the app. Cached 1 h per prefix. A typed `@name` that exists always
  comes first, because the range includes the exact name.
- **Mirror authors:** `hive_accounts_view WHERE name = ANY($1)` over the ~2,700 distinct authors in the mirror.
  The metadata is cut down in SQL to `{"profile": {"name", "about"}}`, both bounded and guarded by
  `IS JSON OBJECT`, which is all `toUser` reads. 0.5 s warm, 1.2 s cold, ~700 kB. Cached 6 h; display-name
  matching runs in memory. Hivemind has no index on profile names, so authors outside the mirror are found by
  account name only.
- The pooler rejects `statement_timeout` as a startup parameter; use the pool's per-query `timeoutMs`.

## 8b. Reblogs (probed 2026-12-24, `src/domain/reblog`)

**Two ids, one table.** In the 24 h to 2026-12-24 there were 1,580 custom_json ops under `follow`, of which
835 reblog-shaped (15 undos), and 595 under the id `reblog` (some apps use it). Hivemind indexes both into
`hivemind_app.hive_reblogs` (`id, blogger_id, post_id, created_at` zone-less, `block_num`; unique
`(blogger_id, post_id)`, indexes on `post_id` and `block_num`): 1,270 rows for the last 28,800 blocks, from 469
bloggers on 731 posts. 289 of them are reblogs of one's own post; 3 are of replies (one under `peak.snaps`);
only 3 target a post older than 30 days. The last 30 days (864,000 blocks): 37,476 rows.

**The operation:** `["reblog",{"account","author","permlink"}]`, undo with `"delete":"delete"`, signed with
`required_posting_auths: [account]`; hivemind ignores one in another account's name.

**One's own reblog and the blog** (probed 2026-12-25). Hivemind's blog (`hivemind_postgrest_utilities.
get_account_blog_page`, called by `bridge.get_account_posts` sort `blog`) reads `hive_feed_cache` for the
account and leaves out every community post (`community_id IS NOT NULL`) the account has no `hive_reblogs` row
for; an own reblog conflicts with the post's own feed row, so the post shows once, at its creation time. In
the 3 hours to 2026-12-26 02:30 UTC, 35 own reblogs of community posts (both ids), all in `hive_reblogs` with
one feed row: PeakD (`reblog` id) in a separate transaction of the same or a later block; Ecency, 3Speak,
hive.blog and others (`follow` id) mostly the same way, and once in the post's own transaction
(@deeanndmathews, block 112,847,758, transaction 0: `comment`, `comment_options`, `custom_json`), which
hivemind stored like the others. Reading an account's newest custom_json by `hafd.account_operations`
(`op_type_id = 18`, `ORDER BY account_op_seq_no DESC LIMIT 20` in a MATERIALIZED CTE) took 0.5–1.2 s cold
(`indexOwnReblog`).

**Ingest page** (the `reblogs` stream): `SELECT id, timestamp, required_posting_auths, json FROM
hafsql.operation_custom_json_view WHERE custom_id = ANY('{follow,reblog}') AND json LIKE '%"reblog"%' AND id > $2
ORDER BY id LIMIT 500`: 14.8 ms on the node (index `hafsql_id_opid_idx`), 185–240 ms round trip.

**Trap:** `hafsql.reblogs` filtered by account name took 4 s (it joins names before filtering); read
`hive_reblogs` by `blogger_id` / `post_id` instead.

## 9. Custom JSON ingest (for likes)

Reading all operations for one custom id since a point in time is fast. Tested with `follow` as a stand-in, last
hour, 287 ms:

```sql
SELECT id, required_posting_auths, json
FROM hafsql.operation_custom_json_view
WHERE custom_id = $1 AND id > $2          -- $2 = last ingested id, or hafsql.id_from_timestamp(...) on first run
ORDER BY id LIMIT 500;
```

`id` is a bigint beyond JavaScript's safe integer range and arrives as a string. Keep it a string or `BigInt` as the
ingest cursor. Note that the `follow` id also carries reblogs (`["reblog", {...}]`, §8b).

## 10. Mirroring content (the ingest job)

Probed 2026-12-19 while building `docs/INGEST.md`.

- **`hafsql.comments` is a view over `hafsql.comments_table`** with per-row lateral joins (latest comment options,
  and vote rshares from `hafd.operations` when those columns are selected). The table holds every column the
  mirror needs (`metadata` is the view's `json_metadata`, `payout` its `total_payout_value`). A 7-day reply
  aggregate took **1,750 ms on the view and 218 ms on the table**, so the ingest reads the table.
- **`comments_table.id` increases with chain order** and is never reused; edits update the row in place
  (`last_edited`), deletions set `deleted`. So "new content since X" is `id > cursor ORDER BY id`, using the
  primary key; edits need a re-read of known rows.
- Volume: **about 8,000 comments a day** (56,500 in 7 days; 100 of them deleted). Root posts plus snaps are ~1,800
  a day, so the 7-day mirror is ~12,400 rows (39 MB with bodies).
- Indexes on `comments_table`: unique `(author, permlink)`, pk `(id)`, `(created, author, parent_author)`,
  `(parent_author, parent_permlink)`, `(root_author, root_permlink)`, `(category, id)`, `(author, created)`,
  `(author, id DESC)`, partial `(parent_author, deleted, id) WHERE parent_author = ''`, GIN `(tags)`.
- Lookups by a list of keys: `unnest($1::text[], $2::text[]) AS k(author, permlink) JOIN comments_table c ON …`
  uses the unique index; 1,000 keys per query in about 0.5–1 s.
- Payout columns are `numeric` with three decimals (HBD); `payout` is the total paid (author + curators +
  beneficiaries).
- `hivemind_app.hive_communities` had **4,268** rows (not 5,487 as §3 said earlier); `created_at` is zone-less UTC.
- `hafsql.operation_custom_json_view.timestamp` is zone-less UTC too (the gateway parses it as UTC).
- No `like` custom_json exists on chain yet (checked over 30 days).

## 11. Moderation: what Hive front-ends hide or grey (probed 2026-12-20)

Read from hivemind's own SQL on the node (`hivemind_postgrest_utilities.get_all_hot_ranked_posts`,
`create_bridge_post_object`, `create_muted_reasons_bitmask`, `hivemind_app.hive_accounts_view`,
`process_root_posts_batch`), then checked on real rows. This is what the bridge API
(`bridge.get_ranked_posts`, `get_post`) uses, so what PeakD, Ecency and hive.blog see.

**Muted reasons.** The bridge reports `stats.muted_reasons` as a list of reason ids, and accepts a
`muted_reasons_filter` list that is turned into a bitmask `1 << id`:

| id | bit | Meaning | Where it comes from |
|---|---|---|---|
| 0 | 1 | Muted by a community moderator (`mutePost`) | `hive_posts.muted_reasons`, set by `community_mute_post` |
| 1 | 2 | Non-member posting in a restricted community (journal / council type) | `hive_posts.muted_reasons`, set at insert (`process_root_posts_batch`) |
| 2 | 4 | Under a muted parent (replies only) | `hive_posts.muted_reasons`, propagated down the thread |
| 3 | 8 | Author's reputation at or below the grey line | computed at read: `hive_accounts_view.is_grayed` |
| 4 | 16 | Author has the muted role (-2) in the post's community | computed at read: `hive_roles.role_id = -2` |

- `hive_posts.is_muted` is true exactly when a stored reason is set (on 2026-12-20, of 7,893 unpaid
  root posts: 22 with reason bit 1, 2 with bit 2, none muted without a reason).
- **Grey** (`stats.gray` in the bridge) = `is_grayed OR is_muted OR role_id = -2`. Front-ends collapse
  or hide grey posts. `is_grayed` is defined in `hive_accounts_view` as raw reputation
  `<= -464800000000` (from `reptracker_app.account_reputations`), i.e. a display reputation of about 1
  or less. Of 2,417 authors in our 8-day mirror, 30 were grey (one, `web2.support`, had 213 posts) and
  68 had a negative raw reputation above the line (not grey; we do not filter them).
- **Hidden** (`stats.hide`) = `hive_posts.is_hidden`. No unpaid root post had it on 2026-12-20; mirrored
  anyway.
- The muted role does **not** mute a member's posts in an open (topic) community at insert time
  (`process_root_posts_batch` only mutes non-members of journal / council communities); the bridge
  flags them at read time, as reason 4.
- The bridge applies **no** filter for a logged-out call (`muted_reasons_filter` empty); front-ends
  grey the flagged posts themselves.

**Shared mute lists.** Personal mutes are `hivemind_app.muted` (`follower` mutes `following`; indexes
`(follower, following)` unique and `(following)`). Accounts can follow another account's mute list
(`hivemind_app.follow_muted`, 1,448 rows). The most followed lists on 2026-12-20: `hive.blog` (761
followers, 956 muted accounts) and `plentyofphish` (630 followers, 914 muted, phishing). Together
1,085 accounts; 8 of them had posted in the last week (bilpcoin troll accounts, a spammer). A personal
`blacklisted` table also exists (`themarkymark` blacklists 71,007 accounts), but no front-end applies
a blacklist without an observer, so we do not.

**What we mirror** (`content.moderation`, bits in `MODERATION`, src/domain/content/content.ts): the five
bridge reasons with the same bits, plus `hidden` (32) and `muteList` (64, the author is muted by
`SHARED_MUTE_LISTS`). The public feed leaves out any post with any bit set.

**Queries** (all through unique indexes):

```sql
-- Per item, with the refresh's state lookup in the same query (1,000 keys: 0.65 s)
SELECT c.author, c.permlink, …, hp.is_muted, hp.muted_reasons, hp.is_hidden, hr.role_id
FROM unnest($1::text[], $2::text[]) AS k(author, permlink)
JOIN hafsql.comments_table c ON c.author = k.author AND c.permlink = k.permlink
LEFT JOIN hivemind_app.hive_accounts ha ON ha.name = c.author
LEFT JOIN hivemind_app.hive_permlink_data pd ON pd.permlink = c.permlink
LEFT JOIN hivemind_app.hive_posts hp ON hp.author_id = ha.id AND hp.permlink_id = pd.id AND hp.counter_deleted = 0
LEFT JOIN hivemind_app.hive_roles hr ON hr.account_id = ha.id AND hr.community_id = hp.community_id;

-- Per author (2,417 authors: 0.11 s)
SELECT v.name, v.is_grayed,
       EXISTS (SELECT 1 FROM hivemind_app.muted m WHERE m.following = v.id
               AND m.follower IN (SELECT id FROM hivemind_app.hive_accounts WHERE name = ANY($2))) AS listed
FROM hivemind_app.hive_accounts_view v WHERE v.name = ANY($1);
```

**What we do not mirror:**

- Observer-based filtering: a logged-in user's own mutes and the mute lists they follow
  (`muted_accounts_by_id_view` per observer: `muted` ∪ `follow_muted` joined to `muted`; blacklists are not
  part of it). A per-user filter at read time, not a mirror column: the Following feed reads it with the
  follow graph (`readFollowGraph`, below); other surfaces do not yet (RECOMMENDER.md §12).
- **Followed mute lists per user** (2026-12-23): `follow_muted fm JOIN muted m ON m.follower = fm.following
  JOIN hive_accounts a ON a.id = m.following WHERE fm.follower = (id of the user)`, all unique indexes
  (`follow_muted_pkey`, `muted_pkey`, `hive_accounts_pkey`), LIMIT 10,000. 2 lists / 1,870 accounts: ~0.5 s round
  trip in the same statement as the follows and mutes. At most 12 lists per user on the node; the biggest list
  (`hive.blog`) mutes ~960. Fallback: `bridge.get_follow_list` (`follow_muted`, then `muted` per list; each answer
  is the whole list, no `limit` argument), up to 10 lists, degraded when more or a list fails.
- Moderation changes after the refresh window (7.5 days): such posts have left the feed by then.
- Downvote-driven hiding: condenser greys posts with heavily negative net rshares. That is a vote
  signal, which we do not use (CLAUDE.md §6).

## 12. Replies (for reply counting and bot detection, 2026-12-20)

- About **45,000 replies in 7 days** (6,400 a day) outside snaps, 28 MB of bodies (average 628
  characters). Read once by id: `comments_table WHERE id > $1 AND NOT deleted AND parent_author <> ''
  AND parent_author <> ALL($containers) ORDER BY id LIMIT 1000` uses the primary key: 14 ms on the
  node, ~1 s round trip with bodies. A 7-day backfill is 45 pages, 77 s with the page pause.
- An all-replies aggregate per author over 7 days with the fingerprint computed in SQL took 3–6 s:
  fine for a one-off probe, too heavy to repeat. The ingest mirrors replies instead (`reply` table)
  and aggregates in our own database.

## 12b. Who voted on an item (the voters list, probed 2026-12-23)

`hivemind_app.hive_votes` has `hive_votes_post_id_voter_id_idx (post_id, voter_id)`; the post's id comes from
`hive_posts_ux1 (author_id, permlink_id, counter_deleted)` with `hive_accounts_ux1 (name)` and
`hive_permlink_data_permlink (permlink)`. A removed vote stays as a row with `vote_percent = 0`: leave it out.
`vote_percent` is in basis points, signed; `rshares` is signed (bigint, read as text).

```sql
-- the item's votes (POST_ID as a scalar subquery, so it is one round trip)
FROM hivemind_app.hive_votes hv JOIN hivemind_app.hive_accounts va ON va.id = hv.voter_id
WHERE hv.post_id = (SELECT hp.id FROM hivemind_app.hive_posts hp
    JOIN hivemind_app.hive_accounts a ON a.id = hp.author_id
    JOIN hivemind_app.hive_permlink_data pd ON pd.id = hp.permlink_id
    WHERE a.name = $1 AND pd.permlink = $2 AND hp.counter_deleted = 0)
  AND hv.vote_percent <> 0
-- biggest first, keyset:  ORDER BY abs(hv.rshares) DESC, va.name DESC LIMIT 21
--                         AND (abs(hv.rshares), va.name) < ($3::bigint, $4)
-- newest first, keyset:   ORDER BY hv.last_update DESC, va.name DESC
--                         AND (hv.last_update, va.name) < ($3::timestamp, $4)   (zone-less, UTC)
-- count and net rshares:  SELECT count(*)::int, coalesce(sum(hv.rshares), 0)::text …
```

Measured from the dev machine, with exactly this SQL (round trips, ~165 ms of each is the network and the
pooler):

| Item | count | biggest p1 / p2 | newest p1 / p2 | one voter | on the node (p1) |
|---|---|---|---|---|---|
| 1,495 votes (@monochromes, a daily contest post) | 191 ms (190 warm) | 182 / 193 ms | 175 / 175 ms | 166 ms | 5.7 ms |
| 1,350 votes (same author, the next day) | 198 ms (177 warm) | 172 / 174 ms | 174 / 174 ms | 166 ms | 5.5 ms |
| 689 votes (@hiveio, first probe) | 818 ms cold | 194 / 172 ms | 507 ms (cold) | 176 ms | 6 ms |

Plan: three unique index lookups for the post id, an index scan of `hive_votes` on `post_id` (all the item's
votes, 0.7 ms for 1,495), a primary-key lookup of each voter's name, then a top-N heapsort. The node's time
grows linearly with the item's votes (about 4 µs a vote), so even 10,000 votes stay near 40 ms on the node:
the round trip dominates, far under the 4 s timeout. Names sort with `COLLATE "C"`, matching the keyset.
Used by `getVotersSummary`, `getVotersPage`, `getVoterOf` in `vote.data.ts`: cached 60 s per item under
`votersTag(author, permlink)`, which our own vote's after-broadcast effect expires; read only when someone opens
the list, through `loadVoters` (origin check, `voters` rate limit per account or IP, no session needed).

## 13. Profiles (measured 2026-12-23, `src/domain/user`, `content`, `comment`, `community`)

One round trip to the node is ~0.17 s; the times below are the node's execution time, then the round trip.

| Need | Query | Timing |
|---|---|---|
| The header (name, created, reputation, followers, following, posts and comments, both metadata JSONs) | `hivemind_app.hive_accounts_view WHERE name = $1` `LEFT JOIN hive_accounts_info_view_lite l ON l.id = v.id` for `post_count` (posts and comments together, shown as such) (`getUserProfile`, cached 10 min). Own Hive Power is not in hivemind: `condenser_api.get_accounts` `vesting_shares` through `vestsToHp`, read alongside (2.5 s budget; without an answer the profile shows without it and is cached 30 s) | 20 ms for acidyo; the join adds an index lookup (EXPLAIN: 0.04 ms, 2026-12-29) |
| Followers / following, newest first, keyset | `hivemind_app.follows` by `following` / `follower` id, `ORDER BY block_num DESC, other DESC`, `(block_num, id) < ($2, $3)`, 30 rows, joined to `hive_accounts_view` by id (`getUserList`, cached 5 min) | followers of acidyo (33k): 1.1 s cold, 68 ms warm; following: 10 ms |
| An author's root posts older than the mirror | hivemind partial index `hive_posts_author_id_id_depth0_idx (author_id, id DESC) WHERE depth = 0 AND counter_deleted = 0`, `created_at < $3` (keys only), then the comment rows by key (below) | keys 2–4 ms for any author |
| An author's snaps / comments | a MATERIALIZED window of the author's 500 newest depth > 0 comments (`AUTHOR_SCAN_BUDGET`), filtered to parent ∈ containers (snaps) or root author ∉ containers (comments, with the root title from `hive_post_data`); a summary row says where the window ended, so a window with no match still continues | 5–15 ms per page, also for a bot writing thousands a day (pizzabot) |
| Comment rows by key (bodies, payout, counts) | `hafsql.comments_table c JOIN unnest($1::text[], $2::text[]) k(author, permlink)` (unique `hafsql_comments_table_un`), up to 100 keys (`chainContentByKeys`) | 1 ms |
| An account's subscriptions with its role | `hafsql.community_subs s LEFT JOIN hafsql.community_roles r ON (community, account) WHERE s.account_name = $1 ORDER BY s.created_at DESC LIMIT 200` (`readSubscriptions`, shared with the viewer's "Your communities") | 35 ms for 54 subscriptions |

Traps found:
- `hafsql.accounts` computes the post count in a subplan: 3.6 s. Use the hivemind lite view.
- Joining hivemind keys to `comments_table` in one query with a constant author makes the planner pick
  `(author, id DESC)` and scan every comment of the author (2–11 s, timeouts for bots); LATERAL, `OFFSET 0` and
  array CTEs did not help. Two round trips (keys from hivemind, then the `unnest` key lookup) are fast and stable.
- `comments_table (author, created)` for root posts reads every reply of a pure commenter (pizzabot: timeout).
  The hivemind partial index above has only root posts.

## 14. Wallet (probed 2026-12-22)

Balances do **not** come from HafSQL: Hive RPC (`condenser_api.get_accounts`, `get_savings_withdraw_from`,
`get_vesting_delegations`, `get_expiring_vesting_delegations`, `rc_api.find_rc_accounts`,
`get_dynamic_global_properties`, `get_current_median_history_price`) returns exact asset amounts at the head
block plus pending savings withdrawals and returning delegations, which HafSQL does not expose; HafSQL's balance
views lag by a block or more and carry HP as floating point. Two reads use HafSQL:

**Incoming delegations** (no RPC lists them by delegatee): `hafsql.delegations` (`delegator`, `delegatee`,
`vests` numeric with 6 places, `timestamp`), index on `delegatee`.

```sql
SELECT delegator, vests::text AS vests, "timestamp" FROM hafsql.delegations
WHERE delegatee = $1 ORDER BY vests DESC LIMIT 250;      -- 170–270 ms (ecency, leo.voter)
```

Checked: for gtg the rows sum to 108528.488851 VESTS, exactly `received_vesting_shares` from RPC.

**History**: the account's operation index walked newest first (skill §12), page picked in a MATERIALIZED CTE,
then joined to the bodies. Indexes used: `hafd.account_operations` unique (account_id, account_op_seq_no) and
(account_id, op_type_id). Op type ids: transfer 2, transfer_to_vesting 3, withdraw_vesting 4,
transfer_to_savings 32, transfer_from_savings 33, cancel_transfer_from_savings 34, claim_reward_balance 39,
delegate_vesting_shares 40, author_reward 51, curation_reward 52, interest 55, fill_vesting_withdraw 56,
fill_transfer_from_savings 59, return_vesting_delegation 62, comment_benefactor_reward 63, producer_reward 64.
Bodies are `{type, value}` with amounts as `{nai, amount, precision}`.

```sql
WITH page AS MATERIALIZED (
  SELECT ao.account_op_seq_no, ao.operation_id FROM hafd.account_operations ao
  WHERE ao.account_id = (SELECT id FROM hafd.accounts WHERE name = $1)
    AND ao.op_type_id = ANY($2::int[])
    AND ($3::bigint IS NULL OR ao.account_op_seq_no < $3::bigint)
  ORDER BY ao.account_op_seq_no DESC LIMIT 51)
SELECT p.account_op_seq_no::text AS seq, o.op_type_id, o.timestamp, o.body
FROM page p JOIN hafsql.haf_operations o ON o.id = p.operation_id
ORDER BY p.account_op_seq_no DESC;
```

Timings (public node, ~170 ms network round trip included): typical accounts (acidyo, theycallmedan, ecency,
starkerz, bgrana75) 170–710 ms for every filter. Accounts with millions of operations are slower for filters
whose types are rare relative to the account's total, because the planner walks the seq index backwards:
the transfers filter took 3.2–3.7 s on blocktrades and 2.5–3.4 s on gtg; filters on very rare types switch to
the (account_id, op_type_id) index (~300 ms). Forcing the op_type index (`ORDER BY seq + 0`) was worse for
frequent types (gtg rewards 5.3 s) and windowed scans did not help, so the plain query stays, with an 8 s
timeout, one attempt and a 60 s cache per page (tag `wallet:<account>`). The page shows the history behind
its own Suspense boundary, so a slow history never holds up the balances.

**Incoming transfers and delegations for notifications** (§7) are a different query on purpose: they are
time-windowed events filtered by minimum amount and sender, merged with other sources on one time cursor,
read from the per-operation tables. The wallet history above pages every financial operation by the
account's own sequence number. Both map their rows through the same exact helpers (`decimalTextToUnits`,
`vestsToHp` at `getVestingRatio()`, the wallet's `amountOf` and `memoOf`); the notification query no longer reads
the float `vests_per_hive`.

## 15. Not yet probed

- Comment tree timing on a post with thousands of replies.
- Voters list timing on a post with 10,000+ votes (1,495 measured; the plan is the same index scan, linear).
- Following timeline with 1,000+ authors.
- Notification `type_id` meanings.
- `hafsql.market_bucket_*` (price history) and `hafsql.balances_history` (a balance chart for the wallet, if ever wanted).
- `hivemind_app.hive_accounts_info_view` timing for profile pages.

## 16. Hive API fallback (2026-12-23, `src/server/hafsql/fallback.ts`)

When HafSQL cannot answer, request-time reads are served from Hive API nodes (`bridge.*`, `condenser_api`,
`account_history_api`) through the hive-rpc gateway (its own node failover), mapped to the **same row** and so
the same DTO by the same mapper.

**The rule (one helper, `readWithFallback({ name, budget, primary, fallback, isMiss? })`):**

- The primary (HafSQL) is raced against a budget. The fallback runs only on an **availability** failure,
  classified once by `hafsqlOutageOf` (`errors.ts`): breaker open, not configured, statement timeout (57014),
  connection / capacity errors; or when the budget runs out (the late primary result is dropped). Any other
  error (bad SQL, a zod failure, a bug) is rethrown and never hidden.
- Both down: the **primary's** error is thrown, so pages keep their existing error / empty states.
- `isMiss`: the primary answered but does not have the item (content published seconds ago, not yet in
  HafSQL). The fallback is tried; it wins only if it has the item. When the fallback answers and has nothing
  either, the result carries `missConfirmed: true`: both sources agree it does not exist. Only that (never a
  fallback-only answer, never a miss whose fallback failed) may become a 404 status (`src/domain/existence`,
  the proxy's existence check: `chainContentPresence`, `accountPresence`).
- `HAFSQL_FORCE_FALLBACK=true` (env, read once in `src/config/env.ts`) skips HafSQL entirely, to click through
  the fallback locally.
- Each fallback is logged (`fallback` logger: name, reason, ms) and counted per name; `/api/health` shows
  `fallback { forced, total, lastAt, reads, active }` (active = forced or a fallback in the last 5 minutes;
  counts are per process).
- Cache: a cached DAL function whose result came from the fallback calls `shortenOnFallback(source)`
  (`src/domain/source/source.data.ts`), i.e. `cacheLife(FALLBACK_CACHE_LIFE)` = stale 15 s, revalidate 30 s,
  expire 120 s. Next.js keeps the shortest of several `cacheLife` calls. A thrown error is never cached.
- A partial answer carries `degraded: true` on the DTO (`Degradable`, `src/domain/source/source.ts`) and the page
  shows the one `DegradedNotice`.
- Request-time fallback content is never written to our mirror (`post-publish.data.ts` mirrors only
  `source: "primary"`). The ingest job's own fallback does write it (below).

**Budgets (`FALLBACK_BUDGET_MS`):** lookup 2.5 s (keyed single-row reads; HafSQL normally answers in
50–300 ms), viewer 2 s (the viewer-state batch must not hold the page's buttons), list 3.5 s (follow graph,
voters, community extras), thread 4 s (comment trees: the recursive walk is the slowest normal read), history
6 s (wallet history pages scan the account's operations). Each is several times the measured normal time, so
a slow-but-working HafSQL is not abandoned, but a hung one does not cost more than one budget plus the node call.

**Per path:**

| Read (name) | Primary | Fallback | Complete? |
|---|---|---|---|
| Content by key (`content.byKeys`): post page outside the mirror, comment and snap permalinks, pinned posts, likes tab, profile archive bodies | hivemind posts by key | `bridge.get_post`, up to 25 keys, 5 at a time | Yes, except `listed` (shared mute lists, unknown: false) and the grey split when `stats.muted_reasons` is absent (approximated from `author_role` and reputation) |
| Just published (`isMiss` on `chainContentByKey`, thread, snap ancestor) | as above | `bridge.get_post` | Yes |
| Comment thread (`comment.thread`) | recursive walk, capped | `bridge.get_post` then `bridge.get_discussion`, BFS by parent, oldest sibling first | Yes up to 1,000 replies; above, the post alone + `degraded` (get_discussion is unbounded) |
| Snap ancestor / compose target (`snap.ancestor`, `snap.composeTarget`) | hivemind | `get_post` walk (8 levels) / `get_account_posts` of the container | Yes |
| Following follow graph (`follow.graph`) | hivemind follows, mutes and followed mute lists | `condenser_api.get_following` pages of 1,000 (start name included again); `bridge.get_follow_list` for the mute lists | First 5,000 follows / 2,000 mutes / 10 mute lists, else `degraded` |
| Profile header (`user.profile`), also the proxy's account existence check | accounts view | `bridge.get_profile` (reputation turned back into raw by `rawReputationOf`); also on a miss (`isMiss`), so a new account is found and an unknown one is confirmed | Yes |
| Followers / following list (`user.list`) | hivemind, by date | `get_followers` / `get_following` (30) + `bridge.get_profiles` | First page only, sorted by name, `degraded`; later pages need HafSQL |
| Community extras (`community.extras`) | one query | `bridge.get_community` + `get_ranked_posts` (created, 20; pinned are first) | Yes |
| Subscriptions (`community.subscriptions`) | hivemind | `bridge.list_all_subscriptions` | Yes, but in the node's order, not join order |
| Viewer votes (`viewer.votes`) | votes view | `account_history_api` (vote + effective vote ops, 1,000) | Exact when the window covers the payout window; else unknown (null), never a wrong "not voted" |
| Viewer follows / joins | as above | follow graph / subscriptions | Unknown when the graph is degraded |
| Viewer reblogs (`viewer.reblogs`) | `hive_reblogs` by blogger | none: no bounded Hive API read answers "has A reblogged these posts" (`get_blog` pages the whole blog) | Unknown (null): the button shows "not reblogged", and pressing it is harmless (a repeat reblog is a no-op) |
| Voters summary, page, own vote (`vote.*`) | votes view | `condenser_api.get_active_votes`, keyset paging in memory (`voterRowsPage`) | Yes |
| Vote counts on cards (`getVoteCounts`) | one batched count query | none on purpose: one `get_active_votes` per item, each returning every vote | Not wired: the route answers 503 and badges show no number |
| Wallet history (`wallet.history`) | `haf_operations` by account sequence | `account_history_api.get_account_history` with the op-type bitmask | Yes, assuming the node's history index equals HafSQL's `account_op_seq_no` (not verified) |

| Author tabs past the mirror (`content.authorPostsPage`, `…SnapsPage`, `…CommentsPage`) | hivemind keys by author | none: hivemind id cursors do not map onto `get_account_posts` paging, so the fallback answers "cannot read now" (null) | No: the tab shows the mirror's items and the `archive` notice; its cursor tries the chain again (kept 30 s) |

**Not wired (and why):** notifications (`bridge.account_notifications` lacks reply targets, excerpts and
moderation; incoming transfers would need history parsing; the page already degrades with a notice);
incoming delegations (no RPC lists them by delegatee); people search and the user directory. (The ingest job has its own fallback, below.)

**Outage bounds (2027-01-01, after the production incident; `fix/hafsql-outage-memory`).** What a slow or
hung node may cost the process, all in the gateway:

- **Bounded queue.** At most `HAFSQL_POOL_SIZE` (5) queries hold a connection and `HAFSQL_MAX_WAITING` (10) wait
  for one (`client.ts`); the next is refused at once with `HafsqlBusyError` (outage `busy`: a read with a
  fallback goes to the Hive API without waiting; not retried, not a breaker failure). Before, pg's own queue
  grew with the request rate and every waiter held its page for the 5 s connect timeout, then retried.
- **Abandoned reads stop.** `readWithFallback` runs the primary under a read signal (`src/server/read-signal.ts`,
  AsyncLocalStorage) that aborts when the budget runs out. The client then makes no further attempt, stops
  waiting for a connection (one that arrives later goes straight back to the pool; a connect that fails later
  still counts for the breaker), and counts a query already running as a breaker failure. A running
  statement is left to its statement timeout: cancelling it would cost the shared node a new connection.
- **Breaker.** Budget misses and statement timeouts (57014) count as failures (5 in a row open it for 60 s); a
  query error that is not an outage (bad SQL) proves the node up. Half-open lets **one** trial query through at
  a time (`trialTimeoutMs` in `src/server/circuit-breaker.ts`), not every request.
- **Fallback deadline.** The Hive API reader runs under a signal that aborts at `FALLBACK_DEADLINE_MS` (10 s;
  the Hive RPC client honours the read signal), and the caller stops waiting then (the primary's error is
  thrown). A read holds its page for at most its budget plus 10 s, whatever both sources do.
- **Logs.** Fallback lines are summarised per read and reason, one line a minute with the count left out
  (`throttledLogger`, `src/server/logger.ts`).
- **No throw into the render where nothing can answer:** the author tabs past the mirror (table above).
- Reproduction: `scripts/hafsql-outage-repro.ts` (fake hung or slow HafSQL and a fake Hive API node on
  localhost, the real gateway and DAL reads, 10 page loads/s of distinct keys). Slow node (4 s mean queries),
  60 s: pages held at once max 45 → 16, hold p90 9.4 s → 2.8 s, max 15.7 s → 3.5 s, pool waiters up to 79 →
  ≤ 10, profile pages failing 284 → 0, log lines 579 → 9. Hung node: max hold 5.5 s → 3.5 s, breaker open
  within ~10 s in both versions. Gateway tests: `src/server/hafsql/outage-bounds.test.ts`.
- These bounds alone did not stop the production growth: that was overload (next bullet).

**Overload: admission control (2027-01-01, same branch).** The process died because requests arrived faster
than it renders pages and nothing limited how many it rendered at once: Node renders on one thread, Next.js
starts every request it is given, and each render in progress holds its page (about 8 MB of heap for a post
page outside the mirror, measured). Reproduced locally (production build, empty mirror in a throwaway
PGlite database, fake HafSQL and Hive API on localhost, distinct `/@user/permlink` and `/@user` URLs plus
segment prefetches): within capacity memory plateaus (after a forced GC: heap ~190–200 MB, array buffers up to
~100 MB, the two 50 MB `cacheMaxMemorySize` caches, whether 1,200 or 4,800 requests were served); past it
(70 requests/s) ~900 requests were in flight after 30 s and the heap went 385 → 1,229 MB in 30 s.

`src/server/admission.ts`, installed in front of the HTTP server by `src/server/startup.ts`, called from `src/instrumentation.ts` (the proxy runs
before the render and never sees it end, so it cannot count renders in progress):

- at most `RENDER_MAX_IN_FLIGHT` (16) requests rendered at once; a page load beyond that waits up to 5 s in a
  queue of `RENDER_MAX_QUEUED` (32), then gets 503 with `Retry-After: 30` and `Cache-Control: no-store`;
- router prefetches are shed first: never queued, refused once half the slots are taken;
- signed-in readers (a session cookie) and `/api/health` are counted but never queued or refused; Next.js's
  static files are not counted;
- `/api/health` shows `load.admission` (in flight, queued, shed per kind) and `load.hafsql` (the gateway's
  in flight, refused, abandoned).

Same 70 requests/s overload with it: heap 220–330 MB throughout (RSS plateau ~780 MB), 2,785 page loads shed,
retained after the load and a forced GC the same as a normal load (heap 201 MB, array buffers 88 MB).

**Finished renders kept in memory: AsyncLocalStorage without AsyncContextFrame (2027-01-01).** With admission
on, production still grew to the limit while at most 16 requests were in flight. A heap snapshot of the live
process showed ~1,700 Next.js work stores alive (resume data caches, cache controllers, tee'd cache-entry
streams), each reached through `<symbol kResourceStore>` on a promise, timer or socket. On Node 22, whose
AsyncLocalStorage runs on async_hooks, every promise and async resource made during a request carries that
request's stores, so anything longer-lived that still holds one (Next.js's cache entries and dedupe maps, a
keep-alive socket, an 8 s timeout) keeps the whole render, and through its stores the renders it shares
entries with. With AsyncContextFrame (the default from Node 24; `--experimental-async-context-frame` on
Node 22 and 23) a settled promise holds no stores.

Measured locally on Node 22.24.0 (production build, HafSQL fake at ~580 ms per query with the pool of 5, Hive
API fake at 300–800 ms with 7 % 503/429 and realistic bodies, 10 distinct post and profile loads a second for
180 s, then 40 s idle, forced GC, `Runtime.queryObjects`):

| Run | AbortController | ReadableStream | Promise | ServerResponse | Heap after GC | Peak heap under load |
|---|---|---|---|---|---|---|
| Node 22 as started in production | 1,385 | 2,461 | 17,886 | 218 | 195 MB | ~260 MB |
| `--experimental-async-context-frame` | 18 | 70 | 1,191 | 8 | 98 MB | 141 MB |
| the flag + gateway I/O detached (`src/server/detached.ts`) | 4 | 28 | 968 | 2 | 97 MB | 138 MB |

`src/server/startup.ts` logs an error at startup when the flag is missing (`src/server/async-context.ts`); it is a Node-only module imported only on the Node runtime, so the edge build no longer reports "Ecmascript file had an error" for it.
The gateways also open connections, start timers and release pooled connections outside the request's
context (`detached`), and Hive API timeouts are cleared when the call ends; an unread error body is cancelled.

**Ingest fallback (built 2026-12-23, `docs/INGEST.md` §9):** the ingest job decides its source once per
pass with the same `hafsqlOutageOf`, plus a staleness trigger (HafSQL more than 100 blocks behind the
chain's last irreversible block; back below 20). On the chain, new, edited and deleted posts and snaps and
likes come from `block_api.get_block_range` (what changed) plus `bridge.get_post` (what it is now), written
through the content mirror's own mapper and write; the refresh re-reads a bounded rotation with
`bridge.get_post`. Its own cursor is a block number in `ingest_state` (`chain`); HafSQL's cursors do not move
during a fallback, so HafSQL re-reads the outage once it is back. Unlike request-time fallback answers, these
rows ARE mirrored: the ingest's job is to keep the mirror fresh, and the next HafSQL pass rewrites them.

**Sharing HafSQL: signed-in readers only, and a budget (2027-01-01).** HafSQL is a free public service; the
owner: "we need to make good use of hafsql, its a free service and we need to respect it". Rules:

- **Request-time HafSQL is for signed-in readers.** A request without a session cookie (anonymous visitors and
  every crawler) never sends a query: `installAdmission` records who each request is for
  (`src/server/request-access.ts`, set once where the request enters the process), `readWithFallback` answers
  such a request from the Hive API straight away (reason `reserved`, counted under `fallback.byReason`, not in
  `total`/`lastAt`), and a direct `hafsql.query` refuses it (`HafsqlReservedError`, an outage to callers, so they
  degrade as they do for one). The proxy's existence checks follow the same rule (mirror, then the Hive API,
  whose "not found" is then the answer). The cookie is only looked at, not verified: a forged one gains HafSQL
  reads within the budget below. `/api/health` keeps its own HafSQL check (the deploy script calls it).
  `HAFSQL_SIGNED_IN_ONLY=false` turns the rule off (to compare; default on). Jobs run outside a request and are
  not affected.
- **A budget on request-time HafSQL whoever asks:** at most `HAFSQL_MAX_QUERIES_PER_SECOND` (4) queries started
  per second, on top of the pool of 5 and its queue of 10; beyond, refused as busy and the Hive API answers. Four
  a second is about half what the pool can run at ~0.6 s a query from our server, and far above what signed-in
  readers need (each page reads 1–3 things from HafSQL, most of them cached). The ingest job is its own process
  with its own client and no budget: light pass 3–5 queries every 30 s, full pass ~25 every 5 minutes (about
  0.2 a second together, docs/INGEST.md §1).
- **Cache entries are shared**: `'use cache'` keys do not include who asked. An anonymous fill is a Hive API
  answer, cached briefly as every fallback answer is (`shortenOnFallback`), and a signed-in reader may get it
  for those seconds: the same DTO, and a partial one keeps its `degraded` notice. A signed-in fill serves
  anonymous readers at its normal life.
- **When both sources fail** for an anonymous request (HafSQL reserved, the Hive API refused or failing): the
  thread is empty and marked degraded (the shared notice), the profile header uses the last good row of that
  account (`createLastGood`, plain values, 2,000 accounts), and archive pages show the mirror's items plus the
  notice. Nothing is thrown into the render for these; the fallback reader logs one line per read a minute.

What anonymous readers lose: anything only HafSQL holds, where no Hive API read exists: an author's posts,
snaps and comments older than the mirror (the Posts, Snaps and Comments tabs stop at the mirror with the
notice), live vote counts next to the arrows (the mirror keeps none and a Hive API read would be one
`get_active_votes` per item: `/api/votes/counts` answers `{ counts: null }` with 200, kept 5 minutes by the
browser, unless a signed-in reader's answer is cached; the badges show no number), people search beyond names
already known, incoming delegations on a wallet tab. Everything else reads the same data from the Hive API,
within its share of the budget.

**Hive API nodes: rotation, rate limits and a budget with shares (2027-01-01).** Every call used to start at the first node,
so our whole load landed on api.hive.blog and got rate-limited (429) first. Now (`src/server/hive-rpc/client.ts`):

- each call starts at the next node in turn and fails over to the following healthy ones (at most 3);
- a node that rate-limits us (429, or 503 with Retry-After) is left alone for its Retry-After, else 60 s doubling
  on each further rate limit in a row, up to 10 minutes; not counted as a failure (failures keep the old rule:
  2 in a row, 30 s);
- politeness limits: `HIVE_RPC_NODE_MAX_CONCURRENT` (4) calls at once and `HIVE_RPC_NODE_MAX_CALLS_PER_SECOND` (4)
  per node, `HIVE_RPC_MAX_CALLS_PER_SECOND` (32 = 8 nodes × 4) across all, never more than the listed nodes' caps
  add up to;
- **shares, so a crawl cannot starve anyone** (`hiveRpcShareOf`, `src/server/request-access.ts`): anonymous
  requests may use `HIVE_RPC_ANONYMOUS_MAX_CALLS_PER_SECOND` (24) of it, and their page reads alone
  `HIVE_RPC_ANONYMOUS_PAGE_MAX_CALLS_PER_SECOND` (16), so the proxy's existence checks always have 8 and signed-in
  readers, the health check and jobs 8 more (the shares shrink in proportion when fewer nodes are listed). The
  ingest job is another process with its own client and budget, so it never competes with the web process;
- **over budget, one read degrades, never a page**: a call with no room is refused at once (`HiveRpcError` kind
  `busy`) and that read behaves as when its node fails: the thread shows the degraded notice, the profile header
  its last good row, and so on, each cached briefly as a fallback answer is (a refused call costs nothing, so
  repeats are cheap). Pages from the mirror (home feeds, Snaps, Videos, communities, search, mirrored posts and
  profiles) need no Hive API call to render and are never refused. Admission control counts renders only;
  an earlier version also refused anonymous page loads while calls were being refused, and under a continuous
  crawl that took the whole site down for anonymous readers for the 2.5 minutes it was live (reverted);
- **a deep URL no source can read now** answers 503: the proxy's existence check (a post or account not in the
  mirror, read with the checks' share) finds HafSQL reserved and the Hive API refusing or failing, and an
  anonymous page load then gets 503 + `Retry-After: 120`, `no-store` and noindex for that URL alone, so crawlers
  back off from exactly those pages (`EXISTENCE.unavailableRetryAfterSeconds`, src/proxy.ts). A signed-in reader,
  and a lookup that is only slow (over its 1.5 s), still get the page;
- `/api/health` `load.hiveRpc`: calls per second against the budget and each share, refusals by reason
  (`budget`, `anonymous`, `anonymous-pages`, `nodes`), and per node its state (healthy, cooling until, failing),
  calls, rate limits and failures.

The default list (`DEFAULT_HIVE_RPC_NODES`) holds only full nodes. Checked 2027-01-01 with one request per API
(condenser_api get_dynamic_global_properties, get_accounts, get_content; database_api list_proposals; rc_api
find_rc_accounts; bridge get_post, get_discussion, get_profile, get_ranked_posts; account_history_api
get_account_history; block_api get_block_range):

| Node | Result |
|---|---|
| api.hive.blog, api.deathwing.me, api.syncad.com, techcoderx.com, rpc.mahdiyari.info, api.c0ff33a.uk, hiveapi.actifit.io, api.openhive.network | every API answered (80–930 ms) |
| hive-api.arcange.eu | every request timed out (8 s): dropped from the list |
| hive.roelandp.nl | condenser get_accounts / get_content and account history answered HTTP 500: not listed |
| anyx.io | every request timed out: not listed |
| hived.emre.sh | no connection: not listed |

Measured locally (production build, 4 fake nodes at 300–800 ms, so the budget is 16 a second with shares of 12
and 8; 10 anonymous deep URLs a second (posts and profiles not in the mirror, no cookie) for 60 s, six mirror
pages a second (home, Snaps, Videos, communities, a mirrored profile and post) and one signed-in deep page a
second): mirror pages 354 of 354 answered 200 (p50 77 ms); deep pages 388 answered 200 and 207 got the 503 +
Retry-After; signed-in pages 55 of 55 answered 200; admission shed nothing; HafSQL received 159 queries, all
from the signed-in pages (634 anonymous reads answered by the Hive API without asking it); no render error
logged. Refusals: 815 by the anonymous share, 8 by the page share, 147 with no node free, 0 by the global budget.

**Expected refusals never reach the render (2027-01-01, `fix/expected-refusals`).** In production the budgets
above worked, but reads that called `hafsql.query` or `hiveRpc.call` inside a `"use cache"` function let the
refusal out: Next.js logs every error thrown out of a cache or a render with its stack, even when a caller
catches it (52,714 log lines in 5 minutes: `HafsqlReservedError` and "not tried" `HiveRpcError`s from the
wallet, followers, people search, governance pages). The rule now:
- An **expected refusal** is HafSQL reserved for signed-in readers, HafSQL busy (rate or queue), or a Hive API
  call not tried (`HiveRpcError` kind `busy`): `expectedRefusal(error)` in `src/server/refusal.ts`, the ONE
  classifier. Outages and bad answers are not refusals and still surface.
- **Every cached read goes through `refusable(name, read, whenRefused)`** (`src/domain/source/source.data.ts`):
  the cached function returns it over a plain reader and never calls a gateway itself (a guard test,
  `refusable-guard.test.ts`, fails otherwise). On a refusal it returns the read's documented "not available
  now" value (null, `REFUSED`, or a page with `degraded: "refused"`), caches it for seconds
  (`REFUSED_CACHE_LIFE`: entries are shared, and the next signed-in reader reads for real), counts it
  (`/api/health` → `load.refusedReads`) and writes one summary line per read and reason per minute (the
  `[refused]` logger). Outside the cache, `unlessRefused` turns `REFUSED` into `ReadRefusedError` (itself an
  expected refusal) for callers that catch; Server Actions log with `logUnlessRefused`.
- **What the reader sees:** the fact is simply missing, or the view's existing notice: the wallet tab and the
  witnesses and proposals lists show their error state with "Try again" (`UnavailableState`), followers /
  following, a profile's communities, people search and the Following feed show the one `DegradedNotice`
  with its "could not be read right now" text (`Degraded.refused`) instead of an empty state; community rules
  and team, the funding line, incoming delegations, vote counts, the KE popover and the viewer's per-item
  state are left out. Every read moved is tested under refusal (`src/domain/source/refusals.test.ts`).
- **Through helpers too (`fix/refusals-via-helpers`).** After d2d76ba about 20 a minute still escaped: the post
  and snap pages of content outside the mirror read it by key through `shareRecentRead` (`chainContentByKey`),
  out of their caches. Now `cachedPostPage` / `cachedSnapPage` return `refusable(…, REFUSED)` and the page shows
  its error state (`UnavailableState`, "Post"); the Likes tab's older likes, a community's pinned posts and the
  app-authority status too; the chain part of an author's or a community's list (`authorChainPage`,
  `scopeChainPage`) answers its "cannot read now" null on a refusal (`nullWhenRefused`). The guard test now
  follows every chain of DAL helpers by name from each cached function to a gateway, so a read behind a helper
  fails it as well; the few helpers and caches that catch in their own body are listed in it with the reason.

## 17. Page load timings: cold loads, per read (2026-12-23, `feature/first-load-speed`)

**Method.** `PERF_TRACE=true` (env, off by default) makes the gateways log one line per read: HafSQL
connection setup and query (`src/server/hafsql`), our DB query (Prisma query events), Hive API call, and each
`readWithFallback` read with its source (`src/server/perf-trace.ts`; labels are table names, never parameters).
`scripts/perf-cold-load.mjs` (no dependencies) requests a path with a browser user agent, reads the HTML
stream as it arrives (first byte, each streamed Suspense boundary `S:n`, end) and prints the trace lines that
started during the request as offsets, marked `seq` (started after every earlier read ended) or `par`:

```
PERF_TRACE=true pnpm start > /tmp/perf.log 2>&1 &
node scripts/perf-cold-load.mjs --log /tmp/perf.log [--repeat 2] /@acidyo /c/hive-167922 /snaps …
```

A path is cold once per process (the `use cache` entries are in memory): restart the server between runs and
warm the process first on other paths (module loading and shared caches are warm on a running site). Paths
were requested 6 s apart, longer than the old 5 s pool idle timeout, as on a quiet site. Production build,
dev machine, one request at a time, a handful per route.

**Caveat:** our DB was reached through the SSH tunnel (65 ms round trip, and 300–480 ms whenever Prisma opened
a new connection), against ~1–5 ms on the server. HafSQL from the dev machine is the same ~165 ms round trip
as from the server. So every "db" step below is far slower than in production, and the HafSQL steps are
representative.

**What was slow (before):**

1. **A new HafSQL connection on almost every cold page: 0.66–0.84 s** (TCP, TLS, authentication) before the
   query's own three round trips. The pool closed idle connections after 5 s, so on a quiet site nearly every
   first load paid it, once per concurrent read (four pinned posts opened four connections at once).
2. **The community page waited on hivemind for everything:** header, About box and the whole feed waited for
   `getCommunityExtras` (1.2 s with the connection); then Hot read each pinned post with its own HafSQL query
   (up to 1.7 s more): 3.5–3.7 s to the feed on communities with pins.
3. **`/snaps` waited on the compose target** (the container's newest post, HafSQL, 1.3 s) before even
   starting the timeline (our mirror).
4. **Post pages outside the mirror** read the post (HafSQL) and only then the thread (HafSQL).

**What changed:**

- Gateway: the pool keeps 3 connections open while idle (`min: 3`, others close after 60 s, TCP keepalive),
  and a query returns its rows before the COMMIT's round trip (the connection goes back to the pool when the
  COMMIT ends). A warm keyed read is now ~0.34 s instead of ~0.5 s, plus no connection setup. Load on the node:
  three idle client connections on its pooler, within our five; no extra queries.
- Community page: header, About and the feeds come from the mirror (`getCommunityProfile` no longer reads
  hivemind); rules and team stream into the About boxes (`CommunityAboutCards` / `CommunityAboutPanel` take the
  extras as a promise); pinned posts are read mirror first, the rest in one `chainContentByKeys`.
- `/snaps`: the compose target is passed to the composer as a promise; the timeline renders without it.
- Post page: the thread is read in parallel with the post (it hangs under the URL's own key in every case).
- Profile header kept a day after its last read (stale-while-revalidate; own edits expire it at once).
- The proxy's existence check and the page read the same profile row or post by key moments apart; the
  page's read sits in a `use cache` function the proxy cannot reach, so both go through `shareRecentRead`
  (`src/domain/source/source.data.ts`, 10 s, failures not shared): one HafSQL query instead of two in a row.

**Before → after** (ms from the request). Before: main at 26a26dd. After: this branch merged with main at
73e5c81, which added the proxy's existence check for real 404s (src/domain/existence). First byte was 20–45 ms
before everywhere; after, it includes the proxy's check: 95–200 ms here (one or two mirror lookups through the
tunnel, a few ms on the server) and ~450 ms for a post outside the mirror (one HafSQL lookup, now shared with
the page: below). HafSQL steps on the critical path are named.

| Route | Before: main content | Before: full | After: first byte | After: main content | After: full | Critical path after |
|---|---|---|---|---|---|---|
| `/snaps` | timeline 1,416 | 1,426 | 29 | timeline 226 | 395 | mirror only; compose target (HafSQL 0.39 s) streams to the composer |
| `/@acidyo` (posts past the mirror) | header 1,349, posts 2,237 | 2,248 | 171 | header 519, posts 2,150 | 2,163 | posts: hivemind keys 0.34 s → `content.byKeys` 1.37 s (incl. a first-use 0.69 s connection) |
| `/@ecency` (posts past the mirror) | header 1,276, posts 2,927 | 2,937 | 112 | header 456, posts 1,689 | 1,705 | posts: keys 0.43 s → `content.byKeys` 0.87 s (node execution, 21 full bodies) |
| `/@tarazkp` (posts in the mirror) | posts 109, header 1,313 | 1,328 | 196 | posts 357, header 534 | 546 | header: profile 0.34 s |
| `/c/hive-174578` (Hot, 2 pins) | header 1,452, feed 3,493 | 3,507 | 95 | header 164, feed 1,417 | 1,430 | feed: extras 0.34 s → pins `content.byKeys` 0.40 s → db (0.42 s tunnel reconnect) |
| `/c/hive-194913` (no pins) | header 1,204, feed 1,538 | 1,548 | 98 | header 170, feed 529 | 540 | feed: extras 0.34 s (Hot needs them to know there are no pins) |
| `/c/hive-167922` (Hot, 4 pins) | header 1,228, feed 3,660 | 3,666 | 95 | header 243, feed 1,843 | 1,854 | feed: extras 0.34 s → pins `content.byKeys` 0.68 s → db (0.47 s tunnel reconnect) |
| `/c/hive-163521` | header 1,243, feed 1,449 | 1,465 | 95 | header 167, feed 843 | 860 | feed: extras 0.67 s (node slow on that run; 0.34 s on others) |
| post in the mirror (`/@oflyhigh/duang`) | post 101, comments 1,798 | 1,813 | 95 | post 174, comments 934 | 949 | comments: thread 0.43 s (+0.40 s tunnel reconnect) |
| post in the mirror (`/@daveks/goodbye-bugaboo`) | post 129, comments 1,389 | 1,404 | 97 | post 177, comments 611 | 627 | comments: thread 0.37 s |
| post outside the mirror (`/@acidyo/build-and-hope`) | post 1,391, comments 2,753 | 2,763 | 445 | post 661, comments 1,647 | 1,655 | proxy: `content.byKeys` 0.34 s (the page reuses it); comments: thread 0.93 s |
| post outside the mirror (`/@ecency/account-recovery-on-hive-the`) | post 1,397, comments 2,079 | 2,093 | 450 | post 671, comments 945 | 959 | proxy: `content.byKeys` 0.35 s (reused); comments: thread 0.35 s |

Cached repeats stayed at 20–55 ms before and after.

**Where the remaining time goes:**

- A warm HafSQL read is two round trips (~0.33 s) plus the node's execution. Execution is small for keyed
  lookups but not for `content.byKeys` with full bodies when the node's cache is cold (0.35–0.9 s for 21
  profile posts or 4 LeoFinance pins).
- Profile Posts past the mirror need two sequential HafSQL reads (hivemind keys, then the rows by key; one
  joined query is slow, §13).
- A community's Hot feed waits for its pinned posts: extras, then the pins outside the mirror (two sequential
  HafSQL reads, ~0.7 s on the server).
- The first reads after a deploy still open connections (0.7 s each) until three are open.
- A post outside the mirror waits for the proxy's existence check (one HafSQL lookup) before its first byte,
  and its thread starts after that.

**Budgets (§16):** unchanged. A warm keyed read is now ~0.34 s, but a first-use connection plus a cold
`content.byKeys` measured 1.4 s, and lowering `lookup` below ~2 s would send those to the Hive API.

## 18. A community's or a topic's New past the mirror (measured 2026-12-27, `feature/scope-history`)

The mirror keeps 30 days (`RETENTION_DAYS`; on 2026-12-27 it held 14 days, 2026-12-13 onward, 16,257 posts). A
community or topic with few root posts in that window (SkateHive, hive-173115: 1 post, 14 snaps; monthly root posts
on the chain 2026: 52, 29, 35, 24, 30, 23, 26, 34, 31, 9, 17, 3) used to end its New after that. Its New now
continues on the chain (`scopeChainPage`, `content.data.ts`), one page per Load more, through the same pager as an
author's posts (`archivePage`, `content.ts`).

| Need | Query | Timing (round trip, 21 keys, two runs) |
|---|---|---|
| A community's unpinned root posts, newest first | `hivemind_app.hive_posts` partial index `hive_posts_community_id_not_is_pinned_idx (community_id, id DESC) WHERE NOT is_pinned AND depth = 0 AND counter_deleted = 0`, `id < $2`, `created_at < $3`, `LIMIT 21`; author and permlink joined by primary key | hive-173115 175/171 ms, hive-167922 194/170 ms, hive-194913 206/172 ms |
| A topic's root posts, newest first | `hive_post_tags (tag_id, post_id DESC)` (unique `hive_post_tags_tag_id_post_id_idx`), then `hive_posts` by primary key with `depth = 0 AND counter_deleted = 0` | photography 228/278 ms, skateboarding 180/191 ms, hive-engine 189/177 ms |
| The page's posts | `chainContentByKeys` (`comments_table` by key, §13) | ~1 ms node time |

- **Trap:** `hive_posts_community_id_id_idx (community_id, id DESC) WHERE counter_deleted = 0` holds replies too:
  without `NOT is_pinned AND depth = 0` the planner takes it and walks every reply of the community (12.7 s for
  hive-173115). Keep the predicate exactly as the partial index's.
- **The boundary is a key, never a time:** the first chain page starts below the hivemind id of the mirror's last
  item, found by its key (`keyIdSql` / `idBeforeSql`: `hive_posts_ux1 (author_id, permlink_id, counter_deleted)`),
  and every later page below the last id shown; the same for an author's posts, snaps and replies
  (`AUTHOR_KEYS_SQL`) and a community's or topic's New. **Trap (found 2026-12-29):** the mirror's `created_at` is
  comments_table's `created`, and hivemind's `hive_posts.created_at` can be a block earlier for the same post
  (evertonwap/natal-de-40-c-como: 10:21:06 vs 10:21:03), so a bound of "created before the mirror's last item"
  alone let that very item through and the profile showed it twice at the seam. The time bound is still passed
  (it narrows nothing the key does not), the key decides.
  No post is shown twice and none is skipped (test: `archive-page.test.ts`, "walks the whole list once").
- **Fallback:** `bridge.get_ranked_posts {sort: "created", tag, start_author, start_permlink}` (the cursor carries the
  last key for it). Hivemind refuses `limit` above 20 (`Assert Exception: limit = 21 outside valid range [1:20]`), so
  it reads a full batch of 20 and goes on after the batch's last post when the answer is full (`bridgeListNext`).
  api.hive.blog leaves the start post out, other nodes may not; `bridgeListPage` drops it either way, plus replies,
  posts not older than the mirror's oldest, and a community's pinned posts on a read from the top. No `post_id`
  in the answer: cards get the stand-in id, as other fallback reads.
- **Cost:** two queries per page (keys, then posts by key), only on a Load more press or when the mirror's first
  page holds less than a page (the next page streams in). Pages are cached per scope and cursor: a page that
  starts in the mirror like New (`NEW_FEED_CACHE_LIFE`), one wholly past it 10 min revalidate, 1 h expiry
  (`CHAIN_PAGE_CACHE_LIFE`, shared with an author's older pages); fallback answers 30 s (`shortenOnFallback`).
  Load more past the mirror counts against `feedArchive` (30 per minute per account or IP,
  `hitRequesterRateLimit`), for an author's posts too; no background backfill.


## 19. Governance: witnesses, proposals, the viewer's votes (measured 2026-12-28, `feature/governance`)

`src/domain/governance/governance.data.ts`. Single runs from this machine against api.hive.blog and the public
HafSQL node; read them as "fast" or "slow".

| Need | Source | Timing | Notes |
|---|---|---|---|
| Witnesses by votes, 100 a page | `condenser_api.get_witnesses_by_vote [from, limit]` | 0.51–0.55 s, 97 KB | Starts AT `from` (inclusive): later pages ask 101 and drop the first. `votes` is micro-VESTS (a string) |
| One witness by name | `condenser_api.get_witness_by_account [name]` | 0.24 s | `null` for an account that is not a witness |
| The viewer's witnesses beyond the loaded pages ("Your votes") | the cached pages above, walked from the top (at most `GOVERNANCE.votedWitnessPages`, 5 = the top 500), then `database_api.find_witnesses { owners }` for any still missing | not measured | `getVotedWitnesses`. The walk reuses the list's and Load more's cached pages (same keys), so usually nothing new; the by-name read (≤ 30 names, cached 3 min per sorted list) has no rank. Rows have condenser's field names, assets as NAI objects |
| Who votes for a witness, with weight (browser) | HAF block explorer REST, `GET {node}/hafbe-api/witnesses/{witness}/voters?page=&page-size=50&sort=vests\|timestamp&direction=desc` on `HAFBE_API_NODES` (api.hive.blog, api.syncad.com) | not measured | `src/client-chain/governance-reads.ts`, read only while the list is open, by any reader; no server read. Answer `{ total_votes, total_pages, voters: [{ voter_name, vests, account_vests, proxied_vests, timestamp }] }`, VESTS as integer micro-VESTS strings; `vests` = `account_vests` + `proxied_vests` is the weight that counts. Accounts voting through a proxy are not rows (their stake is in the proxy's `proxied_vests`). HP with the browser's own `get_dynamic_global_properties` (once per tab per 5 min). page-size max 10000 |
| A profile's Governance tab: witness votes (browser) | `condenser_api.get_accounts [[account]]` (`witness_votes`, `proxy`), then per witness `GET {node}/hafbe-api/witnesses/{name}` (≤ 30, 5 at a time; rank and facts; 404 = no longer a witness, left out) and one `get_dynamic_global_properties` (head block, share price) | not measured | `readAccountWitnessVotes`, `src/client-chain/governance-reads.ts`; nothing under a proxy. Mapped to the row shape by `witnessRowOfHafbe`, then the ONE `toWitness` (`governance-map.ts`); the explorer's `price_feed` is a number of HBD per HIVE |
| … proposal votes (browser) | `database_api.list_proposal_votes { start: [account], limit: 250, order: "by_voter_proposal", status: "all" }`, rows kept where `voter === account`; when one is active, `database_api.list_proposals` (active, 1000) + the treasury's `get_accounts` for the funding line | not measured | `readAccountProposalVotes`. "All" includes proposals that have ended (the chain keeps approvals of expired proposals until they are removed). Votes removed earlier are not there: that history is `update_proposal_votes` operations (HafSQL by voter, or the explorer's `/proposals/{id}/votes/history` one proposal at a time), not built |
| Head block for "last block" ages | `condenser_api.get_dynamic_global_properties` | 0.24 s | Read in the same cached function as the page |
| Proposals of a status, by votes | `database_api.list_proposals { start: [votes, id], order: "by_total_votes", order_direction: "descending", status }` | 0.31–0.33 s | Status `active`, `inactive` (= upcoming), `expired`, `all`, `votable`. `start: []` for the first page; `[votes, id]` is inclusive (drop the first row). All 336 proposals in one call: 0.57 s, 128 KB |
| The treasury's HBD (daily budget) | `condenser_api.get_accounts [["hive.fund"]]` | 0.27 s | 2026-12-28: 23,236,824.483 HBD, so 232,368.244 HBD a day at 1 % (the 1 % rule is from memory of hived's `sps_processor`, not re-checked against the source: the fetch failed) |
| The viewer's witness votes and proxy | `condenser_api.get_accounts [[viewer]]` | 0.27 s | `witness_votes` (A to Z), `proxy` ("" for none) |
| The viewer's proposal votes | `SELECT proposal_id FROM hafsql.proposal_approvals WHERE voter = $1` | ~170 ms | A view over `hafbe_app.current_proposal_votes` joined to `hafd.accounts`; 149 rows for blocktrades |
| … fallback | `database_api.list_proposal_votes { start: [viewer], order: "by_voter_proposal", status: "votable", limit: 100 }` | 0.47–0.50 s, 40 KB | Returns rows past the viewer too: keep `voter === viewer`. `status: "all"` with limit 1000 is 420 KB, so the fallback reads only votable proposals |

- **No current-witness or current-proposal view in `hafsql`.** The only tables are the block explorer's own
  (`hafbe_app.current_witnesses`, `current_witness_votes`, `current_proposals`), an app installed on that node,
  not part of HafSQL: not used. The lists come from Hive RPC, which carries every field shown.
- **Caching:** public lists 3 min revalidate, 4 min expiry (tags `governance:witnesses`, `governance:proposals`);
  the viewer 30 s per account (`governance:viewer:<account>`), expired by their own votes (`refreshGovernance`).
  Load more and witness lookups are rate-limited per requester (`governanceRead`, 60 / min).
- **The funding line:** proposals are paid in order of votes (ties by id) from the day's budget; the return
  proposal (id 0, receiver `steem.dao`) asks for more than any budget, so everything below it is unfunded
  (`fundingOf`, `governance.ts`).

## 20. The reader's browser reads the chain (2027-01-01, `feature/browser-read-posts`)

Why: anonymous readers and crawlers opening deep posts (outside the mirror) made every such page a server
chain read, so under load the anonymous Hive API share ran out and pages were refused (503). Now those reads
happen in the reader's browser, against public Hive API nodes; the server makes none.

**Who gets what** (one pure function, `renderModeOf` in `src/domain/existence/render-mode.ts`; applied by
`browserRead` in `src/proxy.ts`):

| Requester | Post or snap in the mirror | Post or snap not in the mirror | Profile (any section) |
|---|---|---|---|
| Signed in (session cookie) | server page | server page (HafSQL, then the Hive API) | server page |
| Verified search engine | server page | server page, Hive API only, its own share (`HIVE_RPC_CRAWLER_MAX_CALLS_PER_SECOND`, default 4/s) | server page, same share |
| Anyone else, page load | server page from the mirror, marked: comments and the author card read in the browser | **the shell**: 200, noindex, canonical in a `Link` header, `Cache-Control: private, no-cache` | main page of an author with nothing in the mirror: **the account shell**; else the server page, marked |
| Anyone else, client navigation or prefetch | server page from the mirror, marked (as above) | the page route, marked: it renders the browser view, no read | the page route, marked |

A marked post or snap page the mirror holds is read from the mirror alone (`getMirroredPermalink`: post,
else snap; a cross-post shows its original only when the mirror holds that too); its thread is
`BrowserCommentThread` (`bridge.get_discussion` in the browser) and its Author box `BrowserAuthorCard`
(`bridge.get_profile` in the browser). A reply (a comment's permalink) is never in the mirror, so it is the
browser view.

A marked profile page makes no server chain read and no existence lookup (the mirror alone decides; an
unknown account is found out by the browser, which shows the one `MissingNotice`). By section:

| Section | Anonymous reader (marked) |
|---|---|
| Header | read in the browser (`bridge.get_profile`) |
| Posts, Snaps | the mirror's first page alone (`fillFirstPage: false`); the account shell reads posts in the browser (`bridge.get_account_posts`) |
| Likes | our `like` index with the mirror's cards; liked items outside the mirror are left out (`mirrorOnly`) |
| Communities | subscriptions read in the browser (`bridge.list_all_subscriptions`), titles and counts from our mirror through `communityDetailsFor` (a Server Action, DB only) |
| Followers, Following | read in the browser (`condenser_api.get_followers` / `get_following`, then `bridge.get_profiles`), in the node's order (by name), Load more from the last name |
| Comments | **Log in** (`SignInToSee`): replies need HafSQL, and in the browser each reply's thread title would cost one more read per thread |
| Wallet | **Log in** (`SignInToSee`): eight Hive API reads a load, and the balance mapping lives inside the wallet DAL; porting it to a pure module is its own change |

Load more past the mirror (posts, snaps, likes) is a Server Action, never marked, so it still uses the server's
anonymous share (rate-limited per requester).

- **No lookup for the shell.** The proxy asks the mirror only (`mirrorHolds`, our DB, remembered like the
  existence answers); a post the mirror knows was deleted is its 404. Nothing asks the chain, so "not found"
  is decided by the browser (the shared not-found notice, status 200 + noindex).
- **The mark.** A marked request (`RequestAccess.browserReads`) has the Hive API share `browser`, which is
  refused at once without trying a node, and no HafSQL (`hafsqlAllowed`). The post page then reads the mirror alone
  and shows the browser view for what it does not hold (`shownPermalink`). Rule: a page in browser mode must never call a cached chain
  read: its refusal would be cached for 5–15 s and shared with other readers.
- **Search engines** are verified by reverse then forward DNS (`src/domain/seo/crawlers.ts`, pure, over
  `src/server/crawler-dns.ts`): Google, Bing, Apple, Yandex, Baidu by host suffix; answers remembered 24 h,
  at most 10,000, a page load waits at most 400 ms (then treated as anonymous), lookups time out at 2 s and
  are shared while in flight. A claimed search engine that fails the check is anonymous.
- **The browser client** is `src/client-chain/` (lint: only `src/components` imports it; it imports no server
  module): `hive-api.ts` (the public node list `src/config/hive-nodes.ts`, the server's default too; rotation
  from a random start, failover, a resting node last for 30 s, 4 calls in flight, 4 s timeout per node, zod on every
  answer, `credentials: "omit"`, no referrer, no user identifier ever sent) and `reads.ts` (permalink, comment
  tree) over the SAME pure mappers the server DAL uses (`src/domain/*/…-map.ts`, `content-record.ts`,
  `bridge.ts`). What only our database knows (likes, automated accounts, our reblog index) shows as zero or
  unknown in the browser view.
- **The renderer** (`src/domain/content/content-renderer.ts`) is isomorphic and loaded with `import()` on first
  use. `sanitize-html` pulls in postcss only for style attributes, which we drop (`parseStyleAttributes: false`);
  the browser build aliases postcss to a stub that throws (`src/lib/postcss-browser-stub.ts`, next.config.ts).
  The same corpus (ordinary bodies and XSS vectors, `src/test/render-corpus.ts`) must render to one stored file
  in Node and in jsdom (`content-renderer.parity.test.ts`, `content-renderer.browser.test.tsx`), and
  `src/client-chain/parity.test.ts` checks the browser reads build the same DTOs as the server's fallback path.
- **Switch:** `BROWSER_CHAIN_READS` (default on). Off: every page as before.
- **Counted in `/api/health`** under `browserReads`:
  - `pages.post` / `pages.account`: every GET of a post, snap or profile URL, counted once by the proxy
    (page loads, client navigations, prefetches and bots that send no page-load headers alike): `shell`,
    `browserView` (marked, rendered with the browser view, no server chain read) and `server` by requester;
  - `serverChainReads`: HafSQL queries and Hive API calls by reader class (signed-in, crawler, anonymous,
    job), Hive API calls also by read in `hiveApiByRead` (`existence <method>` for the proxy's existence
    check, `page <method>` for everything else; at most 64 names per class, the rest `other`). A lookup
    still running after the proxy's 1.5 s wait counts as `existence` too (it runs in the check's context).

Measured (local production build, fake Hive node, 2027-01-01; see the branch report): a shell costs about
8–9 ms of server CPU, less than the static `/privacy` page (10 ms) and a mirrored post (11.6 ms). Under an
anonymous overload of deep post loads the server made zero chain reads for them and shed under 1 %; with
the switch off the same load was mostly 503.
